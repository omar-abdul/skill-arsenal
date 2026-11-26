import { mkdir } from "node:fs/promises";
import { rejected } from "../domain/errors.js";
import { assertGitRef } from "./source.js";
import { runGit } from "./exec.js";

const localCloneTimeoutMs = 60_000;
const remoteCloneTimeoutMs = 300_000;
const queryTimeoutMs = 15_000;

/** Shorter limit for local `file:` clones; longer limit for network remotes. */
export function cloneTimeoutMsForUrl(url: string): number {
  if (url.startsWith("file:")) {
    return localCloneTimeoutMs;
  }
  return remoteCloneTimeoutMs;
}

export async function cloneGitRepository(input: {
  url: string;
  ref?: string;
  destination: string;
  hooksPath: string;
}): Promise<{ revision: string; ref: string }> {
  await mkdir(input.hooksPath, { recursive: true });
  const ref = input.ref === undefined ? undefined : assertGitRef(input.ref);
  const args = [
    "-c",
    `core.hooksPath=${input.hooksPath}`,
    "-c",
    "protocol.file.allow=always",
    "clone",
    "--depth",
    "1",
    "--no-recurse-submodules",
    "--quiet",
  ];
  if (ref !== undefined) {
    args.push("--branch", ref, "--single-branch");
  }
  args.push("--", input.url, input.destination);
  await runGit(args, { timeoutMs: cloneTimeoutMsForUrl(input.url) });

  const revision = (
    await runGit(["-C", input.destination, "rev-parse", "HEAD"], { timeoutMs: queryTimeoutMs })
  ).trim();
  if (!/^[0-9a-f]{40}$/.test(revision)) {
    throw rejected("Git did not return a commit revision.");
  }
  const branch = (
    await runGit(["-C", input.destination, "rev-parse", "--abbrev-ref", "HEAD"], {
      timeoutMs: queryTimeoutMs,
    })
  ).trim();
  const resolvedRef = ref ?? (branch === "HEAD" ? revision : branch);
  return { revision, ref: assertGitRef(resolvedRef) };
}
