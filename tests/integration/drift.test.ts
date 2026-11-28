import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-drift-"));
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

async function writeSkill(directory: string, description: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "SKILL.md"),
    `---\nname: sveltekit\ndescription: ${description}\n---\n\n# SvelteKit\n`,
    "utf8",
  );
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("project drift", () => {
  it("reports drift, updates a clean copy, and keeps local edits", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "Original");
    const { runtime, io } = capture(home, project);
    const projectSkill = path.join(project, ".agents", "skills", "sveltekit", "SKILL.md");

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await run(["node", "arsenal", "get", "sveltekit", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";

    expect(await run(["node", "arsenal", "status", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      data: {
        project: [{ id: "sveltekit", status: "current" }],
        library: [{ id: "sveltekit", projectStatus: "current" }],
      },
    });
    io.out = "";

    await writeSkill(source, "Global update");
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await readFile(projectSkill, "utf8")).toContain("Original");
    io.out = "";

    expect(await run(["node", "arsenal", "status", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      data: { project: [{ id: "sveltekit", status: "outdated" }] },
    });
    io.out = "";

    expect(await run(["node", "arsenal", "update", "--json"], runtime)).toBe(ExitCode.success);
    expect(await readFile(projectSkill, "utf8")).toContain("Global update");
    io.out = "";

    await writeFile(projectSkill, "local note\n", "utf8");
    await writeSkill(source, "Newer global");
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    io.err = "";

    expect(await run(["node", "arsenal", "update", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out).warnings.join("\n")).toContain("local edits");
    expect(await readFile(projectSkill, "utf8")).toBe("local note\n");
    io.out = "";

    expect(await run(["node", "arsenal", "update", "sveltekit", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(await readFile(projectSkill, "utf8")).toBe("local note\n");
    io.out = "";

    expect(await run(["node", "arsenal", "remove", "sveltekit", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(
      await run(["node", "arsenal", "remove", "sveltekit", "--replace", "--json"], runtime),
    ).toBe(ExitCode.success);
    await expect(access(projectSkill)).rejects.toThrow();

    expect(await run(["node", "arsenal", "uninstall", "sveltekit", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "status", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { library: [], project: [] } });
  });
});
