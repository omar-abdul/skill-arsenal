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
  it("keeps acting on every recorded agent after another agent's folder appears", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "Original");
    const { runtime, io } = capture(home, project);
    const generic = path.join(project, ".agents", "skills", "sveltekit", "SKILL.md");
    const claude = path.join(project, ".claude", "skills", "sveltekit", "SKILL.md");
    const arsenal = async (...args: string[]): Promise<number> => {
      io.out = "";
      return run(["node", "arsenal", ...args, "--json"], runtime);
    };

    expect(await arsenal("install", source)).toBe(ExitCode.success);
    expect(await arsenal("get", "sveltekit")).toBe(ExitCode.success);
    // This creates .claude/, which project detection would otherwise prefer from now on.
    expect(await arsenal("get", "sveltekit", "--agent", "claude-code")).toBe(ExitCode.success);

    await writeSkill(source, "Updated");
    expect(await arsenal("install", source, "--replace")).toBe(ExitCode.success);
    expect(await arsenal("status")).toBe(ExitCode.success);
    const status = JSON.parse(io.out) as {
      data: { agents: string[]; project: { agent: string; status: string }[] };
    };
    expect(status.data.agents).toEqual(["agents", "claude-code"]);
    expect(status.data.project.map((row) => `${row.agent}:${row.status}`)).toEqual([
      "agents:outdated",
      "claude-code:outdated",
    ]);

    expect(await arsenal("update")).toBe(ExitCode.success);
    expect(await readFile(generic, "utf8")).toContain("Updated");
    expect(await readFile(claude, "utf8")).toContain("Updated");

    // An edit to either copy stops a plain remove from deleting any copy.
    await writeFile(generic, `${await readFile(generic, "utf8")}local edit\n`);
    expect(await arsenal("remove", "sveltekit")).toBe(ExitCode.conflict);
    await access(generic);
    await access(claude);
    expect(await arsenal("update", "missing-skill")).toBe(ExitCode.notFound);

    expect(await arsenal("remove", "sveltekit", "--replace")).toBe(ExitCode.success);
    expect(
      (JSON.parse(io.out) as { data: { results: { agent: string }[] } }).data.results.map(
        (result) => result.agent,
      ),
    ).toEqual(["agents", "claude-code"]);
    await expect(access(generic)).rejects.toThrow();
    await expect(access(claude)).rejects.toThrow();
    const lock = JSON.parse(await readFile(path.join(project, "arsenal.lock.json"), "utf8")) as {
      skills: Record<string, unknown>;
    };
    expect(lock.skills["sveltekit"]).toBeUndefined();
  });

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

  it("refuses to update over an unmanaged project skill without --replace", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "Global");
    const handWritten = path.join(project, ".agents", "skills", "sveltekit");
    await writeSkill(handWritten, "Hand-written");
    const skillFile = path.join(handWritten, "SKILL.md");
    const { runtime, io } = capture(home, project);
    const arsenal = async (...args: string[]): Promise<number> => {
      io.out = "";
      return run(["node", "arsenal", ...args, "--agent", "codex", "--json"], runtime);
    };

    expect(await arsenal("install", source)).toBe(ExitCode.success);
    expect(await arsenal("update", "sveltekit")).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ error: { code: "conflict" } });
    expect(await readFile(skillFile, "utf8")).toContain("Hand-written");

    expect(await arsenal("update", "sveltekit", "--replace")).toBe(ExitCode.success);
    expect(await readFile(skillFile, "utf8")).toContain("Global");
  });

  it("does not warn about skills recorded only for another agent", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "Global");
    const { runtime, io } = capture(home, project);
    const arsenal = async (...args: string[]): Promise<number> => {
      io.out = "";
      return run(["node", "arsenal", ...args, "--json"], runtime);
    };

    expect(await arsenal("install", source)).toBe(ExitCode.success);
    expect(await arsenal("get", "sveltekit", "--agent", "codex")).toBe(ExitCode.success);
    expect(await arsenal("update", "--agent", "claude-code")).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { results: [] }, warnings: [] });
  });

  it("writes a shared folder once and records every agent that reads it", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "Global");
    const { runtime, io } = capture(home, project);
    const arsenal = async (...args: string[]): Promise<number> => {
      io.out = "";
      return run(["node", "arsenal", ...args, "--json"], runtime);
    };

    expect(await arsenal("install", source)).toBe(ExitCode.success);
    expect(await arsenal("get", "sveltekit", "--agent", "codex", "--agent", "pi")).toBe(
      ExitCode.success,
    );
    const lock = JSON.parse(await readFile(path.join(project, "arsenal.lock.json"), "utf8")) as {
      skills: Record<string, { targets: { agent: string; path: string }[] }>;
    };
    expect(lock.skills["sveltekit"]?.targets).toEqual([
      { agent: "codex", path: ".agents/skills/sveltekit" },
      { agent: "pi", path: ".agents/skills/sveltekit" },
    ]);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps copies written before a later target fails managed",
    async () => {
      const { chmod } = await import("node:fs/promises");
      const home = await tempDir();
      const project = await tempDir();
      const source = path.join(await tempDir(), "sveltekit");
      await writeSkill(source, "Global");
      const { runtime, io } = capture(home, project);
      const arsenal = async (...args: string[]): Promise<number> => {
        io.out = "";
        return run(["node", "arsenal", ...args, "--json"], runtime);
      };
      expect(await arsenal("install", source)).toBe(ExitCode.success);
      const claude = path.join(project, ".claude");
      await mkdir(claude);
      await chmod(claude, 0o555);
      try {
        expect(
          await arsenal("get", "sveltekit", "--agent", "codex", "--agent", "claude-code"),
        ).not.toBe(ExitCode.success);
      } finally {
        await chmod(claude, 0o755);
      }
      const lock = JSON.parse(await readFile(path.join(project, "arsenal.lock.json"), "utf8")) as {
        skills: Record<string, { targets: { agent: string }[] }>;
      };
      expect(lock.skills["sveltekit"]?.targets.map((target) => target.agent)).toEqual(["codex"]);
      expect(await arsenal("status")).toBe(ExitCode.success);
      expect(JSON.parse(io.out)).toMatchObject({
        data: { project: [{ id: "sveltekit", agent: "codex", status: "current" }] },
      });
    },
  );
});
