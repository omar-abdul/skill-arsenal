import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { conflict, invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { registrySchema, sourcesFileSchema } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { runGit } from "../git/exec.js";
import { assertGitRef, gitCloneUrl } from "../git/source.js";
import { personalRegistry, writeLibraryIndex } from "../library/catalog.js";
import { emptyLibraryLock, libraryGitignore, readLibraryLock } from "../library/store.js";
import { verifyStagedLibrary } from "../library/staged-sync.js";
import { validateLibraryForSync } from "../library/validate-sync.js";
import { assertPortableRelative } from "../security/paths.js";
import { libraryLayout, type LibraryLayout } from "../storage/home.js";
import { readJsonSchema } from "../storage/json.js";
import { withLock } from "../storage/lock.js";
import { publishPulledLibrary, recoverPendingPull } from "../storage/pull-transaction.js";
import { assertRemoteName } from "./setup-library.js";

const queryTimeoutMs = 30_000;
const cloneTimeoutMs = 300_000;
const maxSyncBytes = 100 * 1024 * 1024;
const maxSyncFiles = 10_000;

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

export async function pullLibrary(input: { home: string; remote?: string }): Promise<{
  remote: string;
  status: "restored" | "updated" | "unchanged";
  revision: string;
  skills: number;
}> {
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
      const dirty = await local(["status", "--porcelain", "-z", "--untracked-files=all"]);
      if (hasHead) {
        if (dirty.length > 0)
          throw conflict("The library has local changes. Commit or reconcile them before pulling.");
        await validateCatalog(layout);
      } else {
        if ((await local(["ls-files", "-z"])).length > 0)
          throw conflict("The library has staged files; refuse to replace it.");
        const currentSkills = await validateLibraryForSync(layout);
        try {
          await lstat(layout.registryPath);
          await validateCatalog(layout);
        } catch (error: unknown) {
          if (!isNodeError(error, "ENOENT")) throw error;
        }
        const lock = await readLibraryLock(layout);
        const sources = await readJsonSchema(layout.sourcesPath, sourcesFileSchema);
        const scaffold =
          currentSkills.length === 0 &&
          Object.keys(lock.skills).length === 0 &&
          sources.sources.length === 0 &&
          (await readdir(layout.skillsRoot)).length === 0 &&
          (await readFile(layout.lockfilePath, "utf8")) ===
            `${JSON.stringify(emptyLibraryLock(), null, 2)}\n` &&
          (await readFile(layout.sourcesPath, "utf8")) ===
            `${JSON.stringify({ schemaVersion: 1, sources: [] }, null, 2)}\n` &&
          (await readFile(layout.gitignorePath, "utf8")) === libraryGitignore;
        if (!scaffold) {
          throw conflict(
            "The library is not an empty setup scaffold. Reconcile it before restoring from Git.",
          );
        }
      }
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
      const skills = await validateCatalog(stagedLayout);
      await verifyStagedLibrary(stagedLayout, skills, staged);
      const revision = (await staged(["rev-parse", "HEAD"])).trim();
      if (localFormat !== (await staged(["rev-parse", "--show-object-format"])).trim()) {
        throw rejected("Remote and local repositories use different Git object formats.");
      }
      if (hasHead) {
        if (revision === oldRevision) {
          await writeLibraryIndex(layout, skills);
          return { remote, status: "unchanged", revision, skills: skills.length };
        }
        try {
          await staged(["merge-base", "--is-ancestor", oldRevision, "HEAD"]);
        } catch {
          throw conflict(
            "Library histories diverged. Pull requires a fast-forward; reconcile manually.",
          );
        }
      }
      // Import validated history without advancing the live branch. A copy of the original
      // Git directory retains other branches, tags, stashes, and machine-local configuration.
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
      await rm(path.join(candidate, ".git"), { recursive: true });
      await cp(path.join(layout.libraryRoot, ".git"), path.join(candidate, ".git"), {
        recursive: true,
      });
      const restored = gitAt(candidate, hooks, attributes);
      await restored([
        "update-ref",
        `refs/heads/${branch}`,
        revision,
        ...(hasHead ? [oldRevision] : []),
      ]);
      await restored(["read-tree", revision]);
      await verifyStagedLibrary(stagedLayout, skills, restored);
      await publishPulledLibrary(layout, candidate, async () => {
        await writeLibraryIndex(layout, skills);
      });
      return { remote, status: hasHead ? "updated" : "restored", revision, skills: skills.length };
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
}
