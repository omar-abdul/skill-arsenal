import { execFile } from "node:child_process";
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";

const exec = promisify(execFile);
const source = fileURLToPath(new URL("../../scripts/release.mjs", import.meta.url));
const directories: string[] = [];

async function command(cwd: string, executable: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec(executable, args, { cwd, windowsHide: true });
  return stdout.trim();
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return command(cwd, "git", ...args);
}

async function fixture(): Promise<{ repo: string; remote: string }> {
  const root = await mkdtemp(path.join(tmpdir(), "arsenal-release-"));
  directories.push(root);
  const repo = path.join(root, "repo");
  const remote = path.join(root, "remote.git");
  await mkdir(path.join(repo, "scripts"), { recursive: true });
  await copyFile(source, path.join(repo, "scripts", "release.mjs"));
  await writeFile(
    path.join(repo, "package.json"),
    JSON.stringify(
      {
        name: "release-fixture",
        version: "0.1.2",
        type: "module",
        scripts: { check: 'node -e "process.exit(0)"', build: 'node -e "process.exit(0)"' },
      },
      null,
      2,
    ) + "\n",
  );
  await writeFile(
    path.join(repo, "pnpm-lock.yaml"),
    "lockfileVersion: '9.0'\nimporters:\n  .: {}\n",
  );
  await git(root, "init", "--bare", remote);
  await git(repo, "init", "-b", "main");
  await git(repo, "config", "user.name", "Release Fixture");
  await git(repo, "config", "user.email", "release@example.test");
  await git(repo, "remote", "add", "origin", remote);
  await git(repo, "add", ".");
  await git(repo, "commit", "-m", "initial");
  await git(repo, "push", "-u", "origin", "main");
  return { repo, remote };
}

async function release(repo: string, ...args: string[]): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await exec(process.execPath, ["scripts/release.mjs", ...args], {
      cwd: repo,
      env: process.env,
      windowsHide: true,
      timeout: 120_000,
    });
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    const failure = error as Error & { code?: number; stdout?: string; stderr?: string };
    return { code: failure.code ?? 1, output: (failure.stdout ?? "") + (failure.stderr ?? "") };
  }
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("bumps, commits, tags and atomically pushes to main", async () => {
  const { repo, remote } = await fixture();
  const result = await release(repo, "--", "patch");
  expect(result).toMatchObject({ code: 0 });
  expect(result.output).toContain("Pushed main and v0.1.3");
  const manifest = JSON.parse(await readFile(path.join(repo, "package.json"), "utf8")) as {
    version: string;
  };
  expect(manifest.version).toBe("0.1.3");
  expect(await git(repo, "status", "--porcelain")).toBe("");
  expect(await git(repo, "tag", "--list")).toBe("v0.1.3");
  expect(await git(remote, "rev-parse", "refs/heads/main")).toBe(
    await git(remote, "rev-parse", "refs/tags/v0.1.3^{}"),
  );
});

it("refuses an existing version tag and a main branch behind origin", async () => {
  const tagged = await fixture();
  await git(tagged.repo, "tag", "v0.1.3");
  await git(tagged.repo, "push", "origin", "v0.1.3");
  expect((await release(tagged.repo, "patch")).output).toContain("Tag v0.1.3 already exists");

  const behind = await fixture();
  await writeFile(path.join(behind.repo, "remote-change.txt"), "new commit");
  await git(behind.repo, "add", "remote-change.txt");
  await git(behind.repo, "commit", "-m", "advance remote");
  await git(behind.repo, "push", "origin", "main");
  await git(behind.repo, "reset", "--hard", "HEAD~1");
  expect((await release(behind.repo, "patch")).output).toContain("behind or diverged");
  expect(await git(behind.remote, "tag", "--list")).toBe("");
});

it("refuses dirty trees and non-main branches without bumping or pushing", async () => {
  const { repo, remote } = await fixture();
  await writeFile(path.join(repo, "untracked.txt"), "work");
  expect(await release(repo, "patch")).toMatchObject({ code: 1 });
  expect((await release(repo, "patch")).output).toContain("Commit or stash");
  await rm(path.join(repo, "untracked.txt"));
  await git(repo, "switch", "-c", "topic");
  expect((await release(repo, "minor")).output).toContain("main branch");
  const manifest = JSON.parse(await readFile(path.join(repo, "package.json"), "utf8")) as {
    version: string;
  };
  expect(manifest.version).toBe("0.1.2");
  expect(await git(remote, "tag", "--list")).toBe("");
});
