import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const directories: string[] = [];
async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-preflight-"));
  directories.push(directory);
  return directory;
}

function capture(
  home: string,
  project: string,
): { runtime: Runtime; io: { out: string; err: string } } {
  const io = { out: "", err: "" };
  return {
    runtime: {
      cwd: project,
      env: { ARSENAL_HOME: home },
      stdout: (text) => {
        io.out += text;
      },
      stderr: (text) => {
        io.err += text;
      },
    },
    io,
  };
}

async function skill(root: string, name: string): Promise<string> {
  const source = path.join(root, name);
  await mkdir(source);
  await writeFile(
    path.join(source, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${name} guidance\n---\n\n# ${name}\n`,
  );
  return source;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("get preflight", () => {
  it("does not partly install a multi-agent request when another target is unmanaged", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = await skill(await tempDir(), "demo");
    const { runtime, io } = capture(home, project);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const unmanaged = path.join(project, ".claude", "skills", "demo", "SKILL.md");
    await mkdir(path.dirname(unmanaged), { recursive: true });
    await writeFile(unmanaged, "personal skill\n");
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "get", "demo", "--agent", "pi", "--agent", "claude-code", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(io.out.trim().split("\n")).toHaveLength(1);
    expect(io.err).toBe("");
    expect(await readFile(unmanaged, "utf8")).toBe("personal skill\n");
    await expect(access(path.join(project, ".agents", "skills", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(access(path.join(project, "arsenal.lock.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("does not install the first requested skill when a later skill is missing", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = await skill(await tempDir(), "demo");
    const { runtime, io } = capture(home, project);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "get", "demo", "missing", "--json"], runtime)).toBe(
      ExitCode.notFound,
    );
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "not_found" } });
    await expect(access(path.join(project, ".agents", "skills", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await expect(access(path.join(project, "arsenal.lock.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
