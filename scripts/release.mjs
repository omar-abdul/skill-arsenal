#!/usr/bin/env node
import { execFile } from "node:child_process";
import console from "node:console";
import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argumentsToParse = process.argv.slice(2);
if (argumentsToParse[0] === "--") argumentsToParse.shift();
const [increment, ...extra] = argumentsToParse;

async function run(command, args) {
  try {
    const { stdout } = await exec(command, args, {
      cwd: root,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${command} ${args.join(" ")} failed: ${detail}`, { cause: error });
  }
}

function pnpmCommand() {
  const executable = process.env.npm_execpath;
  if (executable === undefined || executable === "") {
    throw new Error("Run this script through pnpm release -- patch|minor|major.");
  }
  // pnpm may be a Node entry point (Corepack/npm installations) or a native executable.
  if (/\.[cm]?js$/i.test(executable)) return [process.execPath, executable];
  if (/\.cmd$/i.test(executable)) {
    if (process.platform !== "win32" || /["%\r\n]/.test(executable)) {
      throw new Error("Unsupported pnpm .cmd path.");
    }
    return [executable];
  }
  return [executable];
}

async function pnpm(...args) {
  const [command, ...prefix] = pnpmCommand();
  if (process.platform === "win32" && /\.cmd$/i.test(command)) {
    // cmd.exe is required for .cmd shims; all arguments here are fixed script tokens.
    await run(process.env.ComSpec ?? "cmd.exe", [
      "/d",
      "/s",
      "/c",
      `""${command}" ${args.join(" ")}"`,
    ]);
    return;
  }
  await run(command, [...prefix, ...args]);
}

async function git(...args) {
  return run("git", args);
}

async function manifest() {
  return JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
}

function nextVersion(current, kind) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(current);
  if (!match) throw new Error(`Expected a stable x.y.z version, got ${current}.`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (kind === "major") return `${major + 1}.0.0`;
  if (kind === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

async function main() {
  if (!["patch", "minor", "major"].includes(increment) || extra.length > 0) {
    throw new Error("Usage: pnpm release -- patch|minor|major");
  }
  if ((await git("branch", "--show-current")) !== "main") {
    throw new Error("Release only from the main branch.");
  }
  if ((await git("status", "--porcelain", "--untracked-files=all")) !== "") {
    throw new Error("Commit or stash all changes before releasing.");
  }
  const current = (await manifest()).version;
  const version = nextVersion(current, increment);
  const tag = `v${version}`;
  await git("fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main");
  try {
    await git("merge-base", "--is-ancestor", "refs/remotes/origin/main", "HEAD");
  } catch {
    throw new Error(
      "Local main is behind or diverged from origin/main. Integrate remote changes first.",
    );
  }
  const localTag = await git("tag", "--list", tag);
  const remoteTag = await git("ls-remote", "--tags", "--refs", "origin", `refs/tags/${tag}`);
  if (localTag !== "" || remoteTag !== "") {
    throw new Error(`Tag ${tag} already exists locally or on origin.`);
  }

  console.log(`Releasing ${version} from main (origin/main checked).`);
  await pnpm("check");
  await pnpm("build");
  await pnpm("version", increment, "--no-git-tag-version", "--yes");
  if ((await manifest()).version !== version) {
    throw new Error(
      `Version bump did not produce ${version}. Inspect the working tree before retrying.`,
    );
  }
  // Only version metadata belongs in the release commit. Any other changes need review.
  await git("add", "--", "package.json", "pnpm-lock.yaml");
  const changed = await git("diff", "--cached", "--name-only");
  if (changed.split("\n").some((file) => file !== "package.json" && file !== "pnpm-lock.yaml")) {
    throw new Error("Unexpected staged changes. Inspect the working tree before retrying.");
  }
  if (changed === "") throw new Error("No version change to commit.");
  if (
    (await git("status", "--porcelain", "--untracked-files=all"))
      .split("\n")
      .some((line) => line !== "" && !/^(M | M) (package\.json|pnpm-lock\.yaml)$/.test(line))
  ) {
    throw new Error(
      "Version bump changed unexpected files. Inspect the working tree before retrying.",
    );
  }
  await git("commit", "-m", `chore: release ${tag}`);
  await git("tag", "-a", tag, "-m", `Release ${tag}`);
  // GitHub supports atomic pushes: either both the commit and tag arrive or neither does.
  await git("push", "--atomic", "origin", "main", `refs/tags/${tag}`);
  console.log(
    `Pushed main and ${tag} to origin. CI publishes ${version} to npm after verification.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
