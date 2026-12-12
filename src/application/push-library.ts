import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { conflict, invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { runGit } from "../git/exec.js";
import { assertGitRef, gitCloneUrl } from "../git/source.js";
import { libraryCatalogIsCurrent, writeLibraryCatalog } from "../library/catalog.js";
import { validateLibraryForSync } from "../library/validate-sync.js";
import { verifyStagedLibrary } from "../library/staged-sync.js";
import { libraryLayout } from "../storage/home.js";
import { withLock } from "../storage/lock.js";
import { recoverPendingPull } from "../storage/pull-transaction.js";
import { assertRemoteName } from "./setup-library.js";

const timeoutMs = 30_000;
const pushTimeoutMs = 300_000;
// File lists and diffs cover the whole library, which can exceed Git's default 1 MiB output cap.
const maxOutputBytes = 64 * 1024 * 1024;
const publishedPaths = [
  ".gitignore",
  "library.lock.json",
  "registry.json",
  "sources.json",
  "skills",
];

export type PushResult = {
  remote: string;
  status: "preview" | "pushed";
  revision: string | undefined;
  changes: string[];
  diff: string;
  /** False when publishing will regenerate registry.json; the preview leaves it untouched. */
  catalogCurrent: boolean;
};

export async function pushLibrary(input: {
  home: string;
  remote?: string;
  approve: boolean;
  /** Include the full patch instead of the default per-file summary. */
  fullDiff?: boolean;
}): Promise<PushResult> {
  const remote = assertRemoteName(input.remote ?? "origin");
  const layout = libraryLayout(input.home);
  return withLock(layout.libraryLockPath, async () => {
    await recoverPendingPull(layout);
    await mkdir(layout.tmpRoot, { recursive: true });
    // A fresh empty directory prevents an existing hooks path from being repurposed.
    const hooksPath = await mkdtemp(path.join(layout.tmpRoot, "git-hooks-"));
    const attributesPath = path.join(hooksPath, "empty-attributes");
    await writeFile(attributesPath, "");
    try {
      const git = (args: string[], timeout = timeoutMs): Promise<string> =>
        runGit(
          [
            "-c",
            `core.hooksPath=${hooksPath}`,
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.autocrlf=false",
            "-c",
            `core.attributesFile=${attributesPath}`,
            "-c",
            "commit.gpgsign=false",
            "-c",
            "protocol.ext.allow=never",
            "-C",
            layout.libraryRoot,
            ...args,
          ],
          { timeoutMs: timeout, maxOutputBytes },
        );
      const gitDir = await lstat(path.join(layout.libraryRoot, ".git")).catch(() => undefined);
      if (gitDir === undefined || !gitDir.isDirectory() || gitDir.isSymbolicLink()) {
        throw invalidArguments(
          "The personal library is not a Git repository. Run arsenal setup --repo <url>.",
        );
      }
      const root = (await git(["rev-parse", "--show-toplevel"])).trim();
      const actual = await realpath(root);
      const expected = await realpath(layout.libraryRoot);
      if (
        (process.platform === "win32" ? actual.toLowerCase() : actual) !==
        (process.platform === "win32" ? expected.toLowerCase() : expected)
      ) {
        throw rejected("The personal library must be its own Git working tree.");
      }
      try {
        await lstat(path.join(layout.libraryRoot, ".git", "info", "attributes"));
        throw rejected("Remove .git/info/attributes before syncing the library.");
      } catch (error: unknown) {
        if (!isNodeError(error, "ENOENT")) {
          throw error;
        }
      }
      const remotes = (await git(["remote"])).split(/\r?\n/);
      if (!remotes.includes(remote)) {
        throw invalidArguments(
          `Remote ${remote} is not configured. Run arsenal setup --repo <url> -n ${remote}.`,
        );
      }
      const settings = await git(["config", "--local", "--list", "--null"]);
      const keys = settings.split("\0").map((entry) => entry.split("\n", 1)[0]);
      if (
        keys.filter((key) => key === `remote.${remote}.url`).length !== 1 ||
        keys.includes(`remote.${remote}.pushurl`)
      ) {
        throw conflict(
          `Remote ${remote} has multiple URLs or a separate push URL. Resolve it manually.`,
        );
      }
      const url = (await git(["config", "--local", "--get", `remote.${remote}.url`])).trim();
      if (gitCloneUrl(url) === null) {
        throw rejected("Remote URL is not a supported credential-free Git URL.");
      }
      const effective = (await git(["remote", "get-url", "--push", "--all", remote]))
        .trim()
        .split(/\r?\n/);
      if (effective.length !== 1 || effective[0] !== url) {
        throw conflict(
          `Remote ${remote} has a different effective push destination. Resolve Git URL rewrites first.`,
        );
      }
      if ((await git(["diff", "--cached", "--name-only", "-z"])).length > 0) {
        throw conflict(
          "The library already has staged changes. Unstage them before pushing with Arsenal.",
        );
      }
      const tracked = (await git(["ls-files", "-z"])).split("\0").filter(Boolean);
      if (
        tracked.some(
          (file) =>
            !publishedPaths.some((allowed) => file === allowed || file.startsWith(`${allowed}/`)),
        )
      ) {
        throw rejected(
          "Git tracks files outside the shareable library. Review them manually before sync.",
        );
      }
      const skills = await validateLibraryForSync(layout);
      // A preview must not change the library; only an approved publish rebuilds the catalog.
      let catalogCurrent = true;
      if (input.approve) {
        await writeLibraryCatalog(layout, skills);
      } else {
        catalogCurrent = await libraryCatalogIsCurrent(layout, skills);
      }
      const branch = assertGitRef((await git(["symbolic-ref", "--short", "HEAD"])).trim());
      let hasHead = true;
      try {
        await git(["rev-parse", "--verify", "HEAD"]);
      } catch (error: unknown) {
        if (
          !(error instanceof Error) ||
          !/needed a single revision|unknown revision|ambiguous argument/i.test(error.message)
        ) {
          throw error;
        }
        hasHead = false;
      }
      // Review against what the remote last had, not just HEAD: a pull may have merged local
      // skills into a commit that has never been uploaded, and those must appear here too.
      const tracking = `refs/remotes/${remote}/${branch}`;
      let baseline: string[] = [];
      try {
        baseline = [(await git(["rev-parse", "--verify", "--quiet", tracking])).trim()];
      } catch {
        // Never synced with this remote: compare with HEAD (or nothing on an unborn branch).
      }
      let changes: string[];
      let pending: boolean;
      let diff: string;
      try {
        // Respect ignore rules. Missing ignored files fail index verification.
        await git(["add", "-A", "--", ...publishedPaths]);
        const stagedSkills = await validateLibraryForSync(layout);
        await verifyStagedLibrary(layout, stagedSkills, git, {
          registryMayBeMissing: !input.approve,
        });
        changes = (await git(["diff", "--cached", "--name-only", "-z", ...baseline]))
          .split("\0")
          .filter(Boolean);
        pending =
          baseline.length === 0
            ? changes.length > 0
            : (await git(["diff", "--cached", "--name-only", "-z"])).length > 0;
        diff =
          changes.length === 0
            ? ""
            : await git([
                "diff",
                "--cached",
                "--no-ext-diff",
                "--no-color",
                ...(input.fullDiff === true ? [] : ["--stat=200"]),
                ...baseline,
                "--",
                ...publishedPaths,
              ]);
      } catch (error: unknown) {
        await unstage(git, hasHead);
        throw error;
      }
      if (!input.approve) {
        await unstage(git, hasHead);
        return { remote, status: "preview", revision: undefined, changes, diff, catalogCurrent };
      }
      try {
        if (hasHead) {
          const messages = (await git(["log", "--format=%B%x00", "HEAD"]))
            .split("\0")
            .map((message) => message.trim())
            .filter(Boolean);
          if (messages.some((message) => !message.includes("Arsenal-Sync: 1"))) {
            throw rejected(
              "Existing Git history was not published by Arsenal. Review it manually before sync.",
            );
          }
        }
        if (pending) {
          await git(["commit", "-m", "Sync personal skill library", "-m", "Arsenal-Sync: 1"]);
        }
      } catch (error: unknown) {
        await unstage(git, hasHead);
        throw error;
      }
      const revision = (await git(["rev-parse", "HEAD"])).trim();
      try {
        // A failed upload leaves the local commit intact; never force push.
        await git(["push", "--porcelain", remote, `HEAD:refs/heads/${branch}`], pushTimeoutMs);
      } catch (error: unknown) {
        if (
          error instanceof Error &&
          /failed to push some refs|non-fast-forward/i.test(error.message)
        ) {
          throw conflict(
            `Remote ${remote} has changes this library does not. Your commit is kept locally; run arsenal pull${remote === "origin" ? "" : ` ${remote}`} to merge them, then push again.`,
          );
        }
        throw error;
      }
      await git(["update-ref", tracking, revision]);
      return { remote, status: "pushed", revision, changes, diff, catalogCurrent };
    } finally {
      await rm(hooksPath, { recursive: true, force: true });
    }
  });
}

async function unstage(git: (args: string[]) => Promise<string>, hasHead: boolean): Promise<void> {
  // Restore only the index; the working tree remains unchanged, even on an unborn branch.
  if (hasHead) {
    await git(["reset", "-q", "HEAD", "--", ...publishedPaths]);
  } else {
    await git(["read-tree", "--empty"]);
  }
}
