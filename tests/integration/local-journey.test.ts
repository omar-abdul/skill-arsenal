import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-"));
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
    `---\nname: sveltekit\ndescription: ${description}\ntags:\n  - frontend\n---\n\n# SvelteKit\n`,
    "utf8",
  );
  await mkdir(path.join(directory, "references"), { recursive: true });
  await writeFile(
    path.join(directory, "references", "patterns.md"),
    "use load functions\n",
    "utf8",
  );
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("local library journey", () => {
  it("installs a local skill and copies it into a project without tracking the global edit", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "SvelteKit conventions");
    const { runtime, io } = capture(home, project);

    expect(await run(["node", "arsenal", "setup", "--json", "--agent", "pi"], runtime)).toBe(
      ExitCode.success,
    );
    const setup = JSON.parse(io.out) as { ok: boolean; data: { created: boolean } };
    expect(setup.ok).toBe(true);
    expect(setup.data.created).toBe(true);
    io.out = "";

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { id: "sveltekit", status: "installed" },
    });
    io.out = "";

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({ data: { status: "unchanged" } });
    io.out = "";

    expect(await run(["node", "arsenal", "search", "frontend", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      data: { skills: [{ id: "sveltekit", installedInProject: false }] },
    });
    io.out = "";

    expect(
      await run(
        ["node", "arsenal", "get", "sveltekit", "--project-dir", project, "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const projectSkill = path.join(project, ".agents", "skills", "sveltekit", "SKILL.md");
    const references = path.join(
      project,
      ".agents",
      "skills",
      "sveltekit",
      "references",
      "patterns.md",
    );
    expect(await readFile(projectSkill, "utf8")).toContain("SvelteKit conventions");
    expect(await readFile(references, "utf8")).toContain("load functions");
    io.out = "";

    await writeSkill(source, "Updated conventions");
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await readFile(projectSkill, "utf8")).toContain("SvelteKit conventions");
    io.out = "";

    expect(
      await run(
        ["node", "arsenal", "get", "sveltekit", "--project-dir", project, "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    const conflict = JSON.parse(io.out) as { ok: boolean; error: { code: string } };
    expect(conflict.ok).toBe(false);
    expect(conflict.error.code).toBe("conflict");
    expect(await readFile(projectSkill, "utf8")).toContain("SvelteKit conventions");
    io.out = "";

    expect(
      await run(["node", "arsenal", "init", "--project-dir", project, "--json"], runtime),
    ).toBe(ExitCode.success);
    const finderPath = path.join(project, ".agents", "skills", "skill-finder", "SKILL.md");
    expect(await readFile(finderPath, "utf8")).toContain("name: skill-finder");
    expect(await readFile(finderPath, "utf8")).toContain("npx --yes skill-arsenal@latest ");
    io.out = "";
    expect(
      await run(["node", "arsenal", "init", "--project-dir", project, "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { results: [{ status: "unchanged" }] } });
    io.out = "";

    const listed = await run(
      ["node", "arsenal", "list", "--project", "--project-dir", project, "--json"],
      runtime,
    );
    expect(listed).toBe(ExitCode.success);
    const projectList = JSON.parse(io.out) as {
      data: { skills: { id: string; status: string }[] };
    };
    expect(projectList.data.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "sveltekit", status: "managed" }),
        expect.objectContaining({ id: "skill-finder", status: "managed" }),
      ]),
    );
  });

  it("installs and copies a local skill without setup or --agent", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await writeSkill(source, "SvelteKit conventions");
    const { runtime } = capture(home, project);

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await run(["node", "arsenal", "get", "sveltekit", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await readFile(path.join(project, ".agents", "skills", "sveltekit", "SKILL.md"), "utf8"),
    ).toContain("SvelteKit conventions");
  });

  it("rejects partial multi-agent runner upgrades without changing files or their lock", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime } = capture(home, project);
    const pi = path.join(project, ".agents", "skills", "skill-finder", "SKILL.md");
    const claude = path.join(project, ".claude", "skills", "skill-finder", "SKILL.md");
    const lockfile = path.join(project, "arsenal.lock.json");
    expect(
      await run(
        [
          "node",
          "arsenal",
          "init",
          "--agent",
          "pi",
          "--agent",
          "claude-code",
          "--runner",
          "local",
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const before = [
      await readFile(pi, "utf8"),
      await readFile(claude, "utf8"),
      await readFile(lockfile, "utf8"),
    ];
    expect(
      await run(
        ["node", "arsenal", "init", "--agent", "pi", "--runner", "npx", "--replace", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    expect([
      await readFile(pi, "utf8"),
      await readFile(claude, "utf8"),
      await readFile(lockfile, "utf8"),
    ]).toEqual(before);
    expect(
      await run(
        [
          "node",
          "arsenal",
          "init",
          "--agent",
          "pi",
          "--agent",
          "claude-code",
          "--runner",
          "npx",
          "--replace",
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.success);
    expect(await readFile(pi, "utf8")).toContain("npx --yes skill-arsenal@latest ");
    expect(await readFile(claude, "utf8")).toContain("npx --yes skill-arsenal@latest ");
  });

  it("preflights all Finder targets before writing the first", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime } = capture(home, project);
    const managed = path.join(project, ".agents", "skills", "skill-finder", "SKILL.md");
    const existing = path.join(project, ".claude", "skills", "skill-finder", "SKILL.md");
    await mkdir(path.dirname(existing), { recursive: true });
    await writeFile(
      existing,
      "---\nname: skill-finder\ndescription: Existing instructions\n---\n\n# Existing\n",
    );
    expect(
      await run(
        ["node", "arsenal", "init", "--agent", "pi", "--agent", "claude-code", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    await expect(readFile(managed, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(path.join(project, "arsenal.lock.json"), "utf8")).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(existing, "utf8")).toContain("Existing instructions");
  });

  it("allows an explicit local-only runner without silently replacing the npx finder", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    const finderPath = path.join(project, ".agents", "skills", "skill-finder", "SKILL.md");
    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.success);
    const npxFinder = await readFile(finderPath, "utf8");
    io.out = "";
    expect(
      await run(["node", "arsenal", "init", "--runner", "unsupported", "--json"], runtime),
    ).toBe(ExitCode.invalid);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "invalid_arguments" } });
    expect(await readFile(finderPath, "utf8")).toBe(npxFinder);
    io.out = "";
    expect(await run(["node", "arsenal", "init", "--runner", "local", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(await readFile(finderPath, "utf8")).toBe(npxFinder);
    io.out = "";
    expect(
      await run(["node", "arsenal", "init", "--runner", "local", "--replace", "--json"], runtime),
    ).toBe(ExitCode.success);
    const localFinder = await readFile(finderPath, "utf8");
    expect(localFinder).toContain("arsenal list --json --non-interactive");
    expect(localFinder).not.toContain("npx --yes");
    io.out = "";
    expect(await run(["node", "arsenal", "init", "--runner", "local", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({ data: { results: [{ status: "unchanged" }] } });
  });

  it.skipIf(process.platform === "win32")(
    "rejects a skill whose in-tree symlink escapes the skill directory",
    async () => {
      const home = await tempDir();
      const project = await tempDir();
      const source = path.join(await tempDir(), "linked");
      await writeSkill(source, "Linked skill");
      const outside = path.join(await tempDir(), "outside.md");
      await writeFile(outside, "outside\n", "utf8");
      await symlink(outside, path.join(source, "alias.md"));
      const { runtime, io } = capture(home, project);
      expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
      io.out = "";
      expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
        ExitCode.rejected,
      );
      expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    },
  );
});
