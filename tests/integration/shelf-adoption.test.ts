import { access, lstat, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { agentsBlockStartMarker } from "../../src/templates/agents-block.js";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-shelf-"));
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

async function writeValidSkill(directory: string, id: string, description = "Demo"): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "SKILL.md"),
    `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n`,
    "utf8",
  );
}

async function setupHome(runtime: Runtime, io: { out: string }): Promise<void> {
  expect(await run(["node", "arsenal", "setup", "--json", "--agent", "pi"], runtime)).toBe(
    ExitCode.success,
  );
  io.out = "";
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("init AGENTS.md marked block", () => {
  it("uses the local executable in AGENTS.md when init runs with --runner local", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    expect(
      await run(
        ["node", "arsenal", "init", "--runner", "local", "--agent", "pi", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const agents = await readFile(path.join(project, "AGENTS.md"), "utf8");
    expect(agents).toContain("`arsenal list --json --non-interactive`");
    expect(agents).toContain("`arsenal get <id> --json --non-interactive`");
    expect(agents).toContain("Do not install Arsenal.");
    expect(agents).not.toContain("npx");
    io.out = "";

    // Switching runner changes the block, which must be refreshed explicitly.
    expect(await run(["node", "arsenal", "init", "--agent", "pi", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(await readFile(path.join(project, "AGENTS.md"), "utf8")).toBe(agents);
    io.out = "";
    expect(
      await run(["node", "arsenal", "init", "--agent", "pi", "--replace", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(await readFile(path.join(project, "AGENTS.md"), "utf8")).toContain(
      "npx --yes skill-arsenal@latest list",
    );
  });

  it("creates, appends, stays unchanged, conflicts on edit, and refreshes with --replace", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.success);
    const agentsPath = path.join(project, "AGENTS.md");
    let agents = await readFile(agentsPath, "utf8");
    expect(agents).toContain(agentsBlockStartMarker);
    expect(agents).toContain("skill-arsenal@latest ");
    expect(agents).toContain("check the Arsenal registry");
    expect(agents).toContain("get <id>");
    io.out = "";

    const { rm } = await import("node:fs/promises");
    await rm(agentsPath);
    await writeFile(agentsPath, "# Custom guidance\nKeep this line.\n", "utf8");
    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.success);
    agents = await readFile(agentsPath, "utf8");
    expect(agents.startsWith("# Custom guidance\nKeep this line.\n")).toBe(true);
    expect(agents).toContain(agentsBlockStartMarker);
    const lineCount = agents.split("\n").length;
    io.out = "";

    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { agentsMd: "unchanged" } });
    expect((await readFile(agentsPath, "utf8")).split("\n").length).toBe(lineCount);
    io.out = "";

    const edited = agents.replace(
      "check the Arsenal registry",
      "check the Arsenal registry EDITED",
    );
    await writeFile(agentsPath, edited, "utf8");
    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(await readFile(agentsPath, "utf8")).toBe(edited);
    io.out = "";

    expect(await run(["node", "arsenal", "init", "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const refreshed = await readFile(agentsPath, "utf8");
    expect(refreshed).toContain("check the Arsenal registry");
    expect(refreshed).not.toContain("check the Arsenal registry EDITED");
    expect(refreshed.startsWith("# Custom guidance\nKeep this line.\n")).toBe(true);
  });

  it("rejects a symlink AGENTS.md and leaves the project lock unchanged", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const realAgents = path.join(await tempDir(), "AGENTS.md");
    await writeFile(realAgents, "# Real file\n", "utf8");
    await symlink(realAgents, path.join(project, "AGENTS.md"));

    const lockPath = path.join(project, "arsenal.lock.json");
    await expect(access(lockPath)).rejects.toMatchObject({ code: "ENOENT" });

    expect(await run(["node", "arsenal", "init", "--json"], runtime)).toBe(ExitCode.rejected);
    const failure = JSON.parse(io.out) as { ok: boolean; error?: { message: string } };
    expect(failure.ok).toBe(false);
    expect(failure.error?.message).toContain("symlink");
    await expect(access(lockPath)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(
      access(path.join(project, ".agents", "skills", "skill-finder")),
    ).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});

describe("install symlinked skill directories", () => {
  it("copies a directory symlink, rejects escaping in-tree symlinks, and copies internal symlinks as bytes", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const skillDir = path.join(await tempDir(), "demo-skill");
    await writeValidSkill(skillDir, "demo-skill");
    await writeFile(path.join(skillDir, "extra.txt"), "payload\n", "utf8");
    const linkPath = path.join(project, "skill-link");
    await symlink(skillDir, linkPath);

    expect(await run(["node", "arsenal", "install", linkPath, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const installedPath = path.join(home, "library", "skills", "demo-skill", "extra.txt");
    expect(await readFile(installedPath, "utf8")).toBe("payload\n");
    const installedSkill = await lstat(path.join(home, "library", "skills", "demo-skill"));
    expect(installedSkill.isSymbolicLink()).toBe(false);
    io.out = "";

    const escapeSkill = path.join(await tempDir(), "escape-skill");
    await writeValidSkill(escapeSkill, "escape-skill");
    const outside = path.join(await tempDir(), "outside.txt");
    await writeFile(outside, "secret\n", "utf8");
    await symlink(outside, path.join(escapeSkill, "leak.txt"));
    const lockBefore = await readFile(path.join(home, "library", "library.lock.json"), "utf8");

    expect(await run(["node", "arsenal", "install", escapeSkill, "--json"], runtime)).toBe(
      ExitCode.rejected,
    );
    expect(await readFile(path.join(home, "library", "library.lock.json"), "utf8")).toBe(
      lockBefore,
    );
    io.out = "";

    const internalSkill = path.join(await tempDir(), "internal-skill");
    await writeValidSkill(internalSkill, "internal-skill");
    await writeFile(path.join(internalSkill, "notes.txt"), "notes\n", "utf8");
    await symlink(path.join(internalSkill, "notes.txt"), path.join(internalSkill, "alias.txt"));

    expect(await run(["node", "arsenal", "install", internalSkill, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const aliasBytes = await readFile(
      path.join(home, "library", "skills", "internal-skill", "alias.txt"),
      "utf8",
    );
    expect(aliasBytes).toBe("notes\n");
    expect(
      (
        await lstat(path.join(home, "library", "skills", "internal-skill", "alias.txt"))
      ).isSymbolicLink(),
    ).toBe(false);
  });
});

describe("skills-lock provenance on path install", () => {
  async function libraryRecord(
    home: string,
    skillId: string,
  ): Promise<{
    source: { kind: string; url?: string; path?: string; ref?: string; revision?: string };
  }> {
    const lock = JSON.parse(
      await readFile(path.join(home, "library", "library.lock.json"), "utf8"),
    ) as {
      skills: Record<
        string,
        { source: { kind: string; url?: string; path?: string; ref?: string; revision?: string } }
      >;
    };
    return lock.skills[skillId]!;
  }

  it("adopts a bare name from a plain project's agent folder, and a later install's source wins", async () => {
    const home = await tempDir();
    const project = await tempDir(); // deliberately not a Git repository
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);
    const skillDir = path.join(project, ".agents", "skills", "awesome-skill");
    await writeValidSkill(skillDir, "awesome-skill", "Edited locally");
    await writeFile(
      path.join(project, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "awesome-skill": {
            sourceUrl: "https://github.com/acme/skills.git",
            skillPath: "skills/awesome-skill/SKILL.md",
            commit: "abc1234",
          },
        },
      }),
      "utf8",
    );

    expect(await run(["node", "arsenal", "install", "awesome-skill", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({ data: { via: "project-agent-skills" } });
    expect((await libraryRecord(home, "awesome-skill")).source).toEqual({
      kind: "git",
      url: "https://github.com/acme/skills.git",
      path: "skills/awesome-skill",
      revision: "abc1234",
    });
    expect(
      await readFile(path.join(home, "library", "skills", "awesome-skill", "SKILL.md"), "utf8"),
    ).toContain("Edited locally");
    io.out = "";

    // The same content installed from somewhere else records that source instead.
    const elsewhere = path.join(await tempDir(), "awesome-skill");
    await writeValidSkill(elsewhere, "awesome-skill", "Edited locally");
    expect(await run(["node", "arsenal", "install", elsewhere, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "awesome-skill")).source).toEqual({ kind: "local" });
  });

  it("records git provenance from a matching lock and falls back to local otherwise", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const store = path.join(project, "store");
    const skillDir = path.join(store, "skills", "demo-skill");
    await mkdir(skillDir, { recursive: true });
    await writeValidSkill(skillDir, "demo-skill");
    const linkPath = path.join(project, "skills", "demo-skill");
    await mkdir(path.dirname(linkPath), { recursive: true });
    await symlink(skillDir, linkPath);

    const nearLock = path.join(project, "skills-lock.json");
    await writeFile(
      nearLock,
      JSON.stringify({
        version: 1,
        skills: {
          "demo-skill": {
            source: "acme/skills",
            sourceType: "github",
            sourceUrl: "https://github.com/acme/skills.git",
            ref: "main",
            commit: "abc1234",
            skillPath: "packages/demo-skill",
          },
        },
      }),
      "utf8",
    );

    const farLock = path.join(store, ".skill-lock.json");
    await writeFile(
      farLock,
      JSON.stringify({
        version: 1,
        skills: {
          "demo-skill": {
            sourceUrl: "https://github.com/wrong/example.git",
          },
        },
      }),
      "utf8",
    );

    expect(await run(["node", "arsenal", "install", linkPath, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const record = await libraryRecord(home, "demo-skill");
    expect(record.source).toEqual({
      kind: "git",
      url: "https://github.com/acme/skills.git",
      path: "packages/demo-skill",
      ref: "main",
      revision: "abc1234",
    });
    io.out = "";

    const localOnly = path.join(await tempDir(), "local-only");
    await writeValidSkill(localOnly, "local-only");
    expect(await run(["node", "arsenal", "install", localOnly, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "local-only")).source).toEqual({ kind: "local" });
    // Missing lockfiles are not malformed ones.
    expect((JSON.parse(io.out) as { warnings: string[] }).warnings).toEqual([]);
    io.out = "";

    // A lockfile above the enclosing Git root belongs to another tree.
    const outer = await tempDir();
    await writeFile(path.join(outer, "skills-lock.json"), "{ not-json", "utf8");
    const repo = path.join(outer, "repo");
    await mkdir(path.join(repo, ".git"), { recursive: true });
    const inRepo = path.join(repo, "in-repo");
    await writeValidSkill(inRepo, "in-repo");
    expect(await run(["node", "arsenal", "install", inRepo, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((JSON.parse(io.out) as { warnings: string[] }).warnings).toEqual([]);
    io.out = "";

    const malformed = path.join(project, "malformed-skill");
    await writeValidSkill(malformed, "malformed-skill");
    await writeFile(path.join(project, "skills-lock.json"), "{ not-json", "utf8");
    expect(await run(["node", "arsenal", "install", malformed, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const malformedResult = JSON.parse(io.out) as { ok: boolean; warnings: string[] };
    expect(malformedResult.ok).toBe(true);
    expect(malformedResult.warnings.filter((warning) => warning.includes("malformed"))).toEqual([
      `Ignored malformed skills-lock.json at ${path.join(project, "skills-lock.json")}.`,
    ]);
    expect((await libraryRecord(home, "malformed-skill")).source).toEqual({ kind: "local" });
    io.out = "";

    // Reached through a linked folder (like macOS /var -> /private/var), the same bad lockfile has
    // two spellings and is still reported once.
    const alias = path.join(await tempDir(), "alias");
    await symlink(project, alias, "junction");
    const aliased = path.join(alias, "aliased-skill");
    await writeValidSkill(aliased, "aliased-skill");
    expect(await run(["node", "arsenal", "install", aliased, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const aliasedResult = JSON.parse(io.out) as { warnings: string[] };
    expect(aliasedResult.warnings.filter((warning) => warning.includes("malformed"))).toEqual([
      `Ignored malformed skills-lock.json at ${path.join(alias, "skills-lock.json")}.`,
    ]);
    io.out = "";

    const credSkill = path.join(project, "cred-skill");
    await writeValidSkill(credSkill, "cred-skill");
    await writeFile(
      path.join(project, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "cred-skill": {
            sourceUrl: "https://user:secret@github.com/acme/private.git",
          },
        },
      }),
      "utf8",
    );
    const credResultCode = await run(["node", "arsenal", "install", credSkill, "--json"], runtime);
    expect(credResultCode).toBe(ExitCode.success);
    expect((await libraryRecord(home, "cred-skill")).source).toEqual({ kind: "local" });
  });

  it("records the skill directory when skillPath names the SKILL.md file", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const nested = path.join(project, "nested-skill");
    await writeValidSkill(nested, "nested-skill");
    const rootSkill = path.join(project, "root-skill");
    await writeValidSkill(rootSkill, "root-skill");
    await writeFile(
      path.join(project, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "nested-skill": {
            sourceUrl: "https://github.com/acme/skills.git",
            skillPath: "plugins/acme/skills/nested-skill/SKILL.md",
          },
          "root-skill": {
            sourceUrl: "https://github.com/acme/root-skill.git",
            skillPath: "SKILL.md",
          },
        },
      }),
      "utf8",
    );

    expect(await run(["node", "arsenal", "install", nested, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "nested-skill")).source).toEqual({
      kind: "git",
      url: "https://github.com/acme/skills.git",
      path: "plugins/acme/skills/nested-skill",
    });
    io.out = "";
    expect(await run(["node", "arsenal", "install", rootSkill, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "root-skill")).source).toEqual({
      kind: "git",
      url: "https://github.com/acme/root-skill.git",
    });
  });

  it("records local provenance when skillPath contains ..", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const skillDir = path.join(project, "dotdot-skill");
    await writeValidSkill(skillDir, "dotdot-skill");
    await writeFile(
      path.join(project, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "dotdot-skill": {
            sourceUrl: "https://github.com/acme/skills.git",
            skillPath: "../outside",
          },
        },
      }),
      "utf8",
    );

    expect(await run(["node", "arsenal", "install", skillDir, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "dotdot-skill")).source).toEqual({ kind: "local" });
    io.out = "";
  });

  it("records local provenance when commit is present but not a valid hex revision", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await setupHome(runtime, io);

    const skillDir = path.join(project, "bad-commit-skill");
    await writeValidSkill(skillDir, "bad-commit-skill");
    await writeFile(
      path.join(project, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: {
          "bad-commit-skill": {
            sourceUrl: "https://github.com/acme/skills.git",
            commit: "not-a-valid-commit",
          },
        },
      }),
      "utf8",
    );

    expect(await run(["node", "arsenal", "install", skillDir, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((await libraryRecord(home, "bad-commit-skill")).source).toEqual({ kind: "local" });
    io.out = "";
  });
});
