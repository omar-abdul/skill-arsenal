import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const exec = promisify(execFile);
const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-git-"));
  directories.push(directory);
  return directory;
}

function capture(
  home: string,
  cwd: string,
): { runtime: Runtime; io: { out: string; err: string } } {
  const io = { out: "", err: "" };
  const runtime: Runtime = {
    cwd,
    env: { ARSENAL_HOME: home },
    stdout: (text) => {
      io.out += text;
    },
    stderr: (text) => {
      io.err += text;
    },
  };
  return { runtime, io };
}

async function git(repo: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", args, { cwd: repo });
  return stdout.toString();
}

async function commitSkillRepo(): Promise<string> {
  const repo = await tempDir();
  await git(repo, ["init", "-b", "main"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  await git(repo, ["config", "user.name", "Arsenal Test"]);
  await git(repo, ["config", "commit.gpgsign", "false"]);
  const skill = path.join(repo, "skills", "demo");
  await mkdir(skill, { recursive: true });
  await writeFile(
    path.join(skill, "SKILL.md"),
    "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo\n",
    "utf8",
  );
  const other = path.join(repo, "skills", "other");
  await mkdir(other, { recursive: true });
  await writeFile(
    path.join(other, "SKILL.md"),
    "---\nname: other\ndescription: Other skill\n---\n\n# Other\n",
    "utf8",
  );
  await git(repo, ["add", "."]);
  await git(repo, ["commit", "-m", "add skills"]);
  return repo;
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("git install", () => {
  it("clones a file:// repository as a local copy and refuses a different commit", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const repo = await commitSkillRepo();
    const source = pathToFileURL(repo).href;
    const { runtime, io } = capture(home, project);

    expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
    io.out = "";
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.invalid,
    );
    io.out = "";

    expect(
      await run(["node", "arsenal", "install", source, "--skill", "demo", "--json"], runtime),
    ).toBe(ExitCode.success);
    const installed = JSON.parse(io.out) as {
      ok: boolean;
      data: { id: string; source: unknown };
      warnings: string[];
    };
    expect(installed.ok).toBe(true);
    expect(installed.data.id).toBe("demo");
    // A file:// URL only exists on this machine, so no path or URL is recorded anywhere.
    expect(installed.data.source).toEqual({ kind: "local" });
    expect(installed.warnings.join(" ")).toContain("file:// URL only exists on this machine");
    expect(await readFile(path.join(home, "library", "library.lock.json"), "utf8")).not.toContain(
      "file:",
    );
    io.out = "";

    expect(
      await run(
        ["node", "arsenal", "get", "demo", "--agent", "pi", "--project-dir", project, "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const projectSkill = path.join(project, ".agents", "skills", "demo", "SKILL.md");
    expect(await readFile(projectSkill, "utf8")).toContain("Demo skill");
    expect(await readFile(path.join(project, "arsenal.lock.json"), "utf8")).not.toContain("file:");

    await writeFile(
      path.join(repo, "skills", "demo", "SKILL.md"),
      "---\nname: demo\ndescription: Changed skill\n---\n\n# Demo\n",
      "utf8",
    );
    await git(repo, ["add", "."]);
    await git(repo, ["commit", "-m", "change demo"]);
    io.out = "";
    expect(
      await run(["node", "arsenal", "install", source, "--skill", "demo", "--json"], runtime),
    ).toBe(ExitCode.conflict);
    expect(await readFile(projectSkill, "utf8")).toContain("Demo skill");
  }, 30_000);

  it("rejects a credentialed Git URL before cloning", async () => {
    const home = await tempDir();
    const { runtime, io } = capture(home, home);
    expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
    io.out = "";
    expect(
      await run(
        [
          "node",
          "arsenal",
          "install",
          "https://user:token@github.com/example/skills.git",
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
  });
});
