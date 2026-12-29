import { lstat } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";
import { runGit } from "../git/exec.js";
import { redactRemoteUrl } from "../git/source.js";
import { libraryLayout } from "../storage/home.js";
import { withLock } from "../storage/lock.js";
import { recoverPendingPull } from "../storage/pull-transaction.js";
import { assertLibraryIsNotLink, hasOwnGitDirectory } from "./setup-library.js";

const gitTimeoutMs = 15_000;

export type LibraryRemote = {
  name: string;
  urls: string[];
  /** Separate push URLs. Empty when pushes go to `urls`. */
  pushUrls: string[];
};

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

/** Read-only: never creates the Arsenal home, initializes Git or contacts a remote. */
export async function listRemotes(input: { home: string }): Promise<LibraryRemote[]> {
  const layout = libraryLayout(input.home);
  if (!(await exists(layout.home))) {
    return [];
  }
  return withLock(layout.libraryLockPath, async () => {
    await recoverPendingPull(layout);
    await assertLibraryIsNotLink(layout.libraryRoot);
    if (!(await hasOwnGitDirectory(layout.libraryRoot))) {
      return [];
    }
    // Reading the file directly stops Git from discovering a repository above a broken library.
    const settings = await runGit(
      ["config", "--file", path.join(layout.libraryRoot, ".git", "config"), "--list", "--null"],
      { timeoutMs: gitTimeoutMs },
    );
    const remotes = new Map<string, LibraryRemote>();
    for (const entry of settings.split("\0")) {
      const [key = "", ...value] = entry.split("\n");
      const match = /^remote\.(.+)\.(url|pushurl)$/.exec(key);
      const name = match?.[1];
      if (name === undefined) {
        continue;
      }
      const remote = remotes.get(name) ?? { name, urls: [], pushUrls: [] };
      const urls = match?.[2] === "pushurl" ? remote.pushUrls : remote.urls;
      urls.push(redactRemoteUrl(value.join("\n")));
      remotes.set(name, remote);
    }
    return [...remotes.values()];
  });
}
