import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { conflict, invalidArguments, rejected } from "../domain/errors.js";
import { mergeKeyed, type MergeSide } from "../domain/library-merge.js";
import {
  libraryLockSchema,
  registrySchema,
  sourcesFileSchema,
  type LibraryLock,
  type LibrarySkillRecord,
} from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { runGit } from "../git/exec.js";
import { assertGitRef, gitCloneUrl } from "../git/source.js";
import { personalRegistry, writeLibraryIndex } from "../library/catalog.js";
import { emptyLibraryLock, libraryGitignore, readLibraryLock } from "../library/store.js";
import { verifyStagedLibrary } from "../library/staged-sync.js";
import { validateLibraryForSync } from "../library/validate-sync.js";
import { assertPortableRelative } from "../security/paths.js";
import { libraryLayout, type LibraryLayout } from "../storage/home.js";
import { readJsonSchema, writeJsonAtomic } from "../storage/json.js";
import { withLock } from "../storage/lock.js";
import { publishPulledLibrary, recoverPendingPull } from "../storage/pull-transaction.js";
import { assertRemoteName } from "./setup-library.js";

const queryTimeoutMs = 30_000;
const cloneTimeoutMs = 300_000;
const maxSyncBytes = 100 * 1024 * 1024;
const maxSyncFiles = 10_000;
const publishedPaths = [
  ".gitignore",
  "library.lock.json",
  "registry.json",
  "sources.json",
  "skills",
];

function gitAt(root: string, hooks: string, attributes: string) {
  return (args: string[], timeoutMs = queryTimeoutMs): Promise<string> =>
    runGit(
      [
        "-c",
        `core.hooksPath=${hooks}`,
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.autocrlf=false",
        "-c",
        `core.attributesFile=${attributes}`,
        "-c",
        "protocol.ext.allow=never",
        "-c",
        "protocol.file.allow=always",
        "-c",
        "commit.gpgsign=false",
        "-C",
        root,
        ...args,
      ],
      { timeoutMs },
    );
}

function candidateLayout(layout: LibraryLayout, candidate: string): LibraryLayout {
  return {
    ...layout,
    libraryRoot: candidate,
    skillsRoot: path.join(candidate, "skills"),
    lockfilePath: path.join(candidate, "library.lock.json"),
    sourcesPath: path.join(candidate, "sources.json"),
    registryPath: path.join(candidate, "registry.json"),
    gitignorePath: path.join(candidate, ".gitignore"),
  };
}

/** Check the committed tree before checkout: Git must not write links, filters, unsafe paths, or huge files. */
async function preflightTree(git: (args: string[]) => Promise<string>): Promise<void> {
  const records = (await git(["ls-tree", "-r", "-z", "HEAD"])).split("\0").filter(Boolean);
  if (records.length > maxSyncFiles) throw rejected("Remote library has too many files.");
  let total = 0;
  const seen = new Map<string, string>();
  for (const record of records) {
    const tab = record.indexOf("\t");
    if (tab < 0) throw rejected("Invalid Git tree entry.");
    const [mode, kind, oid] = record.slice(0, tab).split(" ");
    const rawPath = record.slice(tab + 1);
    const relative = assertPortableRelative(rawPath);
    if (rawPath !== relative || rawPath.normalize("NFC") !== rawPath) {
      throw rejected(`Remote library path is not portable: ${rawPath}.`);
    }
    const parts = relative.split("/");
    if (
      (mode !== "100644" && mode !== "100755") ||
      kind !== "blob" ||
      !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(oid ?? "")
    ) {
      throw rejected(`Remote library has a non-regular file: ${relative}.`);
    }
    if (
      parts.some((part) => [".git", ".gitattributes", "node_modules"].includes(part.toLowerCase()))
    ) {
      throw rejected(`Remote library contains unsafe Git attributes or directories: ${relative}.`);
    }
    if (parts[0] === "skills") {
      if (parts.length < 3) throw rejected(`Invalid skill path: ${relative}.`);
      assertSkillId(parts[1] ?? "");
    } else if (
      parts.length !== 1 ||
      ![".gitignore", "registry.json", "sources.json", "library.lock.json"].includes(relative)
    ) {
      throw rejected(`Remote library has an unexpected file: ${relative}.`);
    }
    for (let index = 1; index <= parts.length; index += 1) {
      const prefix = parts.slice(0, index).join("/");
      const folded = prefix.toLowerCase();
      const other = seen.get(folded);
      if (other !== undefined && other !== prefix) {
        throw conflict(`Remote library contains colliding paths: ${relative}.`);
      }
      seen.set(folded, prefix);
    }
    const size = Number((await git(["cat-file", "-s", oid ?? ""])).trim());
    if (!Number.isSafeInteger(size) || size < 0 || size > 4 * 1024 * 1024) {
      throw rejected(`Remote library file exceeds the size limit: ${relative}.`);
    }
    total += size;
    if (total > maxSyncBytes) throw rejected("Remote library exceeds the size limit.");
  }
  for (const required of [".gitignore", "registry.json", "sources.json", "library.lock.json"]) {
    if (!seen.has(required)) throw rejected(`Remote library is missing ${required}.`);
  }
}

async function validateCatalog(
  layout: LibraryLayout,
): Promise<Awaited<ReturnType<typeof validateLibraryForSync>>> {
  const skills = await validateLibraryForSync(layout);
  const registry = await readJsonSchema(layout.registryPath, registrySchema);
  if (!isDeepStrictEqual(registry, personalRegistry(skills))) {
    throw rejected("Remote registry.json does not match the validated skill directories.");
  }
  return skills;
}

export type PullResult = {
  remote: string;
  /** merged: local work was kept alongside the remote and still needs arsenal push. */
  status: "restored" | "updated" | "unchanged" | "merged";
  revision: string;
  skills: number;
  /** Skills whose local version differs from the remote and was kept. */
  keptLocal: string[];
  /** Entries both sides changed, settled by --prefer. */
  conflicts: string[];
  /** True when the library holds changes the remote does not have yet. */
  unpublished: boolean;
};

export async function pullLibrary(input: {
  home: string;
  remote?: string;
  /** Which side wins entries both sides changed; without it such entries fail the pull. */
  prefer?: MergeSide;
}): Promise<PullResult> {
  const remote = assertRemoteName(input.remote ?? "origin");
  const layout = libraryLayout(input.home);
  return withLock(layout.libraryLockPath, async () => {
    await recoverPendingPull(layout);
    await mkdir(layout.tmpRoot, { recursive: true });
    const workspace = await mkdtemp(path.join(layout.tmpRoot, "pull-"));
    const hooks = path.join(workspace, "hooks");
    const attributes = path.join(workspace, "attributes");
    await mkdir(hooks);
    await writeFile(attributes, "");
    const local = gitAt(layout.libraryRoot, hooks, attributes);
    try {
      const gitDir = await lstat(path.join(layout.libraryRoot, ".git")).catch(() => undefined);
      if (gitDir === undefined || !gitDir.isDirectory() || gitDir.isSymbolicLink()) {
        throw invalidArguments(
          "The personal library is not a Git repository. Run arsenal setup --repo <url>.",
        );
      }
      const root = await realpath((await local(["rev-parse", "--show-toplevel"])).trim());
      const expectedRoot = await realpath(layout.libraryRoot);
      if (
        (process.platform === "win32" ? root.toLowerCase() : root) !==
        (process.platform === "win32" ? expectedRoot.toLowerCase() : expectedRoot)
      ) {
        throw rejected("The library must be its own Git working tree.");
      }
      const configured = (await local(["remote"])).split(/\r?\n/);
      if (!configured.includes(remote)) {
        throw invalidArguments(
          `Remote ${remote} is not configured. Run arsenal setup --repo <url> -n ${remote}.`,
        );
      }
      const settings = await local(["config", "--local", "--list", "--null"]);
      const keys = settings.split("\0").map((entry) => entry.split("\n", 1)[0]);
      if (keys.filter((key) => key === `remote.${remote}.url`).length !== 1) {
        throw conflict(`Remote ${remote} has multiple URLs. Resolve it manually.`);
      }
      const url = (await local(["config", "--local", "--get", `remote.${remote}.url`])).trim();
      if (gitCloneUrl(url) === null)
        throw rejected("Remote URL is not a supported credential-free Git URL.");
      const effective = (await local(["remote", "get-url", "--all", remote])).trim().split(/\r?\n/);
      if (effective.length !== 1 || effective[0] !== url) {
        throw conflict(
          `Remote ${remote} has a different effective fetch destination. Resolve Git URL rewrites first.`,
        );
      }
      const branch = assertGitRef((await local(["symbolic-ref", "--short", "HEAD"])).trim());
      const localFormat = (await local(["rev-parse", "--show-object-format"])).trim();
      let hasHead = true;
      let oldRevision = "";
      try {
        oldRevision = (await local(["rev-parse", "--verify", "HEAD"])).trim();
      } catch (error: unknown) {
        if (
          !(error instanceof Error) ||
          !/needed a single revision|unknown revision|ambiguous argument/i.test(error.message)
        )
          throw error;
        hasHead = false;
      }
      const dirty =
        (await local(["status", "--porcelain", "-z", "--untracked-files=all"])).length > 0;
      // The live library is the local side of any reconciliation, so it must be valid as it
      // stands. A clean committed library must also carry a current catalog.
      const localSkills = await validateLibraryForSync(layout);
      if (hasHead && !dirty) await validateCatalog(layout);
      const candidate = path.join(workspace, "candidate");
      await runGit(
        [
          "-c",
          `core.hooksPath=${hooks}`,
          "-c",
          "core.fsmonitor=false",
          "-c",
          "core.autocrlf=false",
          "-c",
          `core.attributesFile=${attributes}`,
          "-c",
          "protocol.ext.allow=never",
          "-c",
          "protocol.file.allow=always",
          "clone",
          "--no-checkout",
          "--no-recurse-submodules",
          "--single-branch",
          "--branch",
          branch,
          "--quiet",
          "--",
          url,
          candidate,
        ],
        {
          timeoutMs: cloneTimeoutMs,
          monitor: { directory: candidate, maxBytes: 256 * 1024 * 1024 },
        },
      );
      const staged = gitAt(candidate, hooks, attributes);
      await preflightTree(staged);
      await staged(["checkout", "--force", "HEAD", "--"], cloneTimeoutMs);
      const stagedLayout = candidateLayout(layout, candidate);
      // Git does not record empty directories, so a library without skills has no skills/.
      await mkdir(stagedLayout.skillsRoot, { recursive: true });
      const remoteSkills = await validateCatalog(stagedLayout);
      await verifyStagedLibrary(stagedLayout, remoteSkills, staged);
      const revision = (await staged(["rev-parse", "HEAD"])).trim();
      if (localFormat !== (await staged(["rev-parse", "--show-object-format"])).trim()) {
        throw rejected("Remote and local repositories use different Git object formats.");
      }
      const tracking = `refs/remotes/${remote}/${branch}`;
      // Import validated history as objects only; the live branch moves at publish time.
      await local(
        [
          "fetch",
          "--no-tags",
          "--no-write-fetch-head",
          "--",
          pathToFileURL(candidate).href,
          "HEAD",
        ],
        cloneTimeoutMs,
      );
      const base = hasHead ? await mergeBase(local, oldRevision, revision) : undefined;
      if (hasHead && base === revision) {
        // The remote has nothing this library lacks; local work stays as it is.
        await local(["update-ref", tracking, revision]);
        await writeLibraryIndex(layout, localSkills);
        return {
          remote,
          status: "unchanged",
          revision: oldRevision,
          skills: localSkills.length,
          keptLocal: [],
          conflicts: [],
          unpublished: oldRevision !== revision || dirty,
        };
      }

      const baseState = base === undefined ? emptyState() : await committedState(local, base);
      const localState = await liveState(layout);
      const remoteState = await liveState(stagedLayout);
      const skillMerge = mergeKeyed({
        base: baseState.skills,
        local: localState.skills,
        remote: remoteState.skills,
        prefer: input.prefer,
      });
      const sourceMerge = mergeKeyed({
        base: baseState.sources,
        local: localState.sources,
        remote: remoteState.sources,
        prefer: input.prefer,
      });
      const ignoreMerge = mergeKeyed({
        base: baseState.gitignore,
        local: localState.gitignore,
        remote: remoteState.gitignore,
        prefer: input.prefer,
      });
      const conflicts = [
        ...skillMerge.conflicts,
        ...sourceMerge.conflicts.map((id) => `source ${id}`),
        ...ignoreMerge.conflicts,
      ];
      if (conflicts.length > 0 && input.prefer === undefined) {
        throw conflict(
          `This library and ${remote} both changed ${conflicts.join(", ")}. Nothing was changed. ` +
            `Rerun with arsenal pull --prefer local to keep this machine's versions, or --prefer remote to take ${remote}'s.`,
        );
      }

      // Build the merged tree on top of the validated remote checkout.
      const keptLocal: string[] = [];
      for (const id of new Set([...skillMerge.merged.keys(), ...remoteState.skills.keys()])) {
        const chosen = skillMerge.merged.get(id);
        if (isDeepStrictEqual(chosen, remoteState.skills.get(id))) continue;
        const target = path.join(stagedLayout.skillsRoot, id);
        await rm(target, { recursive: true, force: true });
        if (chosen !== undefined) {
          await cp(path.join(layout.skillsRoot, id), target, {
            recursive: true,
            errorOnExist: true,
            force: false,
          });
          keptLocal.push(id);
        }
      }
      const mergedLock: LibraryLock = {
        schemaVersion: 1,
        skills: Object.fromEntries(skillMerge.merged),
      };
      if (!isDeepStrictEqual(mergedLock.skills, Object.fromEntries(remoteState.skills))) {
        await writeJsonAtomic(stagedLayout.lockfilePath, mergedLock);
      }
      if (!isDeepStrictEqual(sourceMerge.merged, remoteState.sources)) {
        await writeJsonAtomic(stagedLayout.sourcesPath, {
          schemaVersion: 1,
          sources: [...sourceMerge.merged.values()],
        });
      }
      const mergedIgnore = ignoreMerge.merged.get(".gitignore") ?? libraryGitignore;
      if (mergedIgnore !== remoteState.gitignore.get(".gitignore")) {
        await writeFile(stagedLayout.gitignorePath, mergedIgnore, "utf8");
      }
      const mergedSkills = await validateLibraryForSync(stagedLayout);
      const registry = personalRegistry(mergedSkills);
      if (
        !isDeepStrictEqual(
          await readJsonSchema(stagedLayout.registryPath, registrySchema),
          registry,
        )
      ) {
        await writeJsonAtomic(stagedLayout.registryPath, registry);
      }
      const skills = await validateCatalog(stagedLayout);

      // Carry the local Git directory over so other branches, tags, stashes, and
      // machine-local configuration survive the swap.
      await rm(path.join(candidate, ".git"), { recursive: true });
      await cp(path.join(layout.libraryRoot, ".git"), path.join(candidate, ".git"), {
        recursive: true,
      });
      const restored = gitAt(candidate, hooks, attributes);
      await restored(["read-tree", "--empty"]);
      await restored(["add", "-A", "--", ...publishedPaths]);
      await verifyStagedLibrary(stagedLayout, skills, restored);
      const tree = (await restored(["write-tree"])).trim();
      const remoteTree = (await restored(["rev-parse", `${revision}^{tree}`])).trim();
      // Local commits the remote lacks need a merge commit so the next push fast-forwards.
      // Otherwise the branch moves to the remote revision and any kept local work stays
      // uncommitted, exactly as it was before the pull, for push to preview.
      const localCommits = hasHead && base !== oldRevision;
      let head = revision;
      if (localCommits) {
        head = (
          await restored([
            "commit-tree",
            tree,
            "-p",
            oldRevision,
            "-p",
            revision,
            "-m",
            `Merge personal skill library from ${remote}`,
            "-m",
            "Arsenal-Sync: 1",
          ])
        ).trim();
      } else {
        await restored(["read-tree", revision]);
      }
      await restored([
        "update-ref",
        `refs/heads/${branch}`,
        head,
        ...(hasHead ? [oldRevision] : []),
      ]);
      await restored(["update-ref", tracking, revision]);
      await publishPulledLibrary(layout, candidate, async () => {
        await writeLibraryIndex(layout, skills);
      });
      const merged = localCommits || tree !== remoteTree;
      return {
        remote,
        status: merged ? "merged" : hasHead ? "updated" : "restored",
        revision: head,
        skills: skills.length,
        keptLocal,
        conflicts,
        unpublished: merged,
      };
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
}

type SourcesFile = z.infer<typeof sourcesFileSchema>;
type SourceRecord = SourcesFile["sources"][number];

type SyncState = {
  skills: Map<string, LibrarySkillRecord>;
  sources: Map<string, SourceRecord>;
  gitignore: Map<string, string>;
};

function emptyState(): SyncState {
  return { skills: new Map(), sources: new Map(), gitignore: new Map() };
}

function toState(
  lock: LibraryLock,
  sources: SourcesFile,
  gitignore: string | undefined,
): SyncState {
  return {
    skills: new Map(Object.entries(lock.skills)),
    sources: new Map(sources.sources.map((source) => [source.id, source])),
    gitignore: new Map(gitignore === undefined ? [] : [[".gitignore", gitignore]]),
  };
}

async function liveState(layout: LibraryLayout): Promise<SyncState> {
  return toState(
    await readLibraryLock(layout),
    await readJsonSchema(layout.sourcesPath, sourcesFileSchema),
    await readFile(layout.gitignorePath, "utf8"),
  );
}

/**
 * The common ancestor only decides which side changed an entry; it is never materialized.
 * Unreadable base metadata degrades to an empty base, which keeps every entry from both
 * sides and turns differing ones into conflicts rather than silent deletions.
 */
async function committedState(
  git: (args: string[]) => Promise<string>,
  revision: string,
): Promise<SyncState> {
  async function show(file: string): Promise<string | undefined> {
    try {
      return await git(["show", `${revision}:${file}`]);
    } catch {
      return undefined;
    }
  }
  function parse<T>(text: string | undefined, schema: z.ZodType<T>): T | undefined {
    if (text === undefined) return undefined;
    try {
      const parsed = schema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
  return toState(
    parse(await show("library.lock.json"), libraryLockSchema) ?? emptyLibraryLock(),
    parse(await show("sources.json"), sourcesFileSchema) ?? { schemaVersion: 1, sources: [] },
    await show(".gitignore"),
  );
}

async function mergeBase(
  git: (args: string[]) => Promise<string>,
  left: string,
  right: string,
): Promise<string | undefined> {
  try {
    return (await git(["merge-base", left, right])).trim();
  } catch (error: unknown) {
    // merge-base exits 1 for unrelated histories. Confirm both commits exist so any
    // other failure still surfaces.
    await git(["rev-parse", "--verify", "--quiet", `${left}^{commit}`]);
    await git(["rev-parse", "--verify", "--quiet", `${right}^{commit}`]).catch(() => {
      throw error;
    });
    return undefined;
  }
}
