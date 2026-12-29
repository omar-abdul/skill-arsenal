import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type { AgentId } from "../agents/adapters.js";
import { conflict, invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { runGit } from "../git/exec.js";
import { gitCloneUrl } from "../git/source.js";
import { createLibrary } from "../library/store.js";
import { libraryLayout } from "../storage/home.js";
import { withLock } from "../storage/lock.js";
import { recoverPendingPull } from "../storage/pull-transaction.js";

const gitTimeoutMs = 15_000;

/** Deliberately narrower than Git's full ref grammar: one portable, unambiguous name. */
export function assertRemoteName(name: string): string {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) {
    throw invalidArguments("Remote name must be a lowercase slug starting with a letter.");
  }
  return name;
}

function validatedRemoteUrl(value: string): string {
  const url = gitCloneUrl(value);
  if (url === null) {
    throw rejected("Personal library remote must be a Git URL or repository shorthand.");
  }
  return url;
}

export async function assertLibraryIsNotLink(root: string): Promise<void> {
  try {
    if ((await lstat(root)).isSymbolicLink()) {
      throw rejected("The library directory must not be a symlink.");
    }
  } catch (error: unknown) {
    if (!isNodeError(error, "ENOENT")) {
      throw error;
    }
  }
}

export async function hasOwnGitDirectory(root: string): Promise<boolean> {
  try {
    const info = await lstat(path.join(root, ".git"));
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw rejected("The library has an unsupported .git file or link.");
    }
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

export async function setupLibrary(input: {
  home: string;
  preferredAgents: readonly AgentId[];
  repo?: string;
  remoteName?: string;
  replaceRemote?: boolean;
}): Promise<{
  created: boolean;
  home: string;
  remote: string | undefined;
  remoteConfigured: boolean;
  remoteReplaced: boolean;
}> {
  // Reject invalid names/URLs and meaningless options before creating personal storage.
  if (
    input.repo === undefined &&
    (input.remoteName !== undefined || input.replaceRemote === true)
  ) {
    throw invalidArguments("--name and --replace-remote require --repo <url>.");
  }
  const remote =
    input.repo === undefined ? undefined : assertRemoteName(input.remoteName ?? "origin");
  const url = input.repo === undefined ? undefined : validatedRemoteUrl(input.repo);
  const layout = libraryLayout(input.home);
  return withLock(layout.libraryLockPath, async () => {
    await recoverPendingPull(layout);
    await assertLibraryIsNotLink(layout.libraryRoot);
    const { created } = await createLibrary(input.home, input.preferredAgents);
    if (url === undefined || remote === undefined) {
      return {
        created,
        home: layout.home,
        remote: undefined,
        remoteConfigured: false,
        remoteReplaced: false,
      };
    }
    if (!(await hasOwnGitDirectory(layout.libraryRoot))) {
      // Git init retains existing skills and metadata; setup never fetches or merges.
      await runGit(["init", "-b", "main", "--", layout.libraryRoot], {
        timeoutMs: gitTimeoutMs,
      });
    }
    const root = (
      await runGit(["-C", layout.libraryRoot, "rev-parse", "--show-toplevel"], {
        timeoutMs: gitTimeoutMs,
      })
    ).trim();
    const actual = await realpath(root);
    const expected = await realpath(layout.libraryRoot);
    if (
      (process.platform === "win32" ? actual.toLowerCase() : actual) !==
      (process.platform === "win32" ? expected.toLowerCase() : expected)
    ) {
      throw rejected("The library must be its own Git working tree.");
    }
    const remotes = (
      await runGit(["-C", layout.libraryRoot, "remote"], { timeoutMs: gitTimeoutMs })
    ).split(/\r?\n/);
    // Case-fold collisions are ambiguous on case-insensitive filesystems and in CLI usage.
    const existingName = remotes.find((name) => name.toLowerCase() === remote);
    if (existingName !== undefined) {
      if (existingName !== remote) {
        throw conflict(`A remote named ${remote} already exists with different capitalization.`);
      }
      const settings = await runGit(
        ["-C", layout.libraryRoot, "config", "--local", "--list", "--null"],
        {
          timeoutMs: gitTimeoutMs,
        },
      );
      const keys = settings.split("\0").map((entry) => entry.split("\n", 1)[0]);
      const urlKey = `remote.${remote}.url`;
      if (
        keys.filter((key) => key === urlKey).length !== 1 ||
        keys.includes(`remote.${remote}.pushurl`)
      ) {
        throw conflict(
          `Remote ${remote} has multiple URLs or a separate push URL. Resolve it manually.`,
        );
      }
      const existing = (
        await runGit(["-C", layout.libraryRoot, "config", "--local", "--get", urlKey], {
          timeoutMs: gitTimeoutMs,
        })
      ).trim();
      if (existing !== url) {
        if (input.replaceRemote !== true) {
          // Never leak an existing URL, which may have been set up outside Arsenal with a secret.
          throw conflict(
            `Remote ${remote} has a different URL. Pass --replace-remote to change it.`,
          );
        }
        await runGit(["-C", layout.libraryRoot, "remote", "set-url", remote, url], {
          timeoutMs: gitTimeoutMs,
        });
        return { created, home: layout.home, remote, remoteConfigured: true, remoteReplaced: true };
      }
      return { created, home: layout.home, remote, remoteConfigured: false, remoteReplaced: false };
    }
    await runGit(["-C", layout.libraryRoot, "remote", "add", remote, url], {
      timeoutMs: gitTimeoutMs,
    });
    return { created, home: layout.home, remote, remoteConfigured: true, remoteReplaced: false };
  });
}
