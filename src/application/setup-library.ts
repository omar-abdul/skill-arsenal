import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import type { AgentId } from "../agents/adapters.js";
import { conflict, isNodeError, rejected } from "../domain/errors.js";
import { runGit } from "../git/exec.js";
import { gitCloneUrl } from "../git/source.js";
import { createLibrary } from "../library/store.js";
import { libraryLayout } from "../storage/home.js";
import { withLock } from "../storage/lock.js";

const gitTimeoutMs = 15_000;

function validatedRemoteUrl(value: string): string {
  const url = gitCloneUrl(value);
  if (url === null) {
    throw rejected("Personal library remote must be a Git URL or repository shorthand.");
  }
  return url;
}

async function assertLibraryIsNotLink(root: string): Promise<void> {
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

async function hasOwnGitDirectory(root: string): Promise<boolean> {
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
}): Promise<{ created: boolean; home: string; remoteConfigured: boolean }> {
  // Reject credentialed/unsupported URLs before creating any personal storage.
  const url = input.repo === undefined ? undefined : validatedRemoteUrl(input.repo);
  const layout = libraryLayout(input.home);
  return withLock(layout.libraryLockPath, async () => {
    await assertLibraryIsNotLink(layout.libraryRoot);
    const { created } = await createLibrary(input.home, input.preferredAgents);
    if (url === undefined) {
      return { created, home: layout.home, remoteConfigured: false };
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
    const remoteName = "origin";
    const remotes = (
      await runGit(["-C", layout.libraryRoot, "remote"], { timeoutMs: gitTimeoutMs })
    ).split(/\r?\n/);
    if (remotes.includes(remoteName)) {
      const existing = (
        await runGit(
          ["-C", layout.libraryRoot, "config", "--local", "--get", `remote.${remoteName}.url`],
          {
            timeoutMs: gitTimeoutMs,
          },
        )
      ).trim();
      if (existing !== url) {
        // Never leak an existing URL, which may have been set up outside Arsenal with a secret.
        throw conflict("The library already has a different origin remote. Resolve it manually.");
      }
      return { created, home: layout.home, remoteConfigured: false };
    }
    await runGit(["-C", layout.libraryRoot, "remote", "add", remoteName, url], {
      timeoutMs: gitTimeoutMs,
    });
    return { created, home: layout.home, remoteConfigured: true };
  });
}
