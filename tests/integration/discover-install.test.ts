import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-discover-"));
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

async function writeValidSkill(directory: string, id: string, description: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "SKILL.md"),
    `---\nname: ${id}\ndescription: ${description}\n---\n\n# ${id}\n`,
    "utf8",
  );
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("discover and install from local trees", () => {
  it("requires --skill for multi-skill sources, rejects duplicate ids, and warns on invalid siblings", async () => {
    const home = await tempDir();
    const { runtime, io } = capture(home, home);

    expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
    io.out = "";

    const multiRoot = await tempDir();
    await writeValidSkill(path.join(multiRoot, "alpha"), "alpha", "Alpha skill");
    await writeValidSkill(path.join(multiRoot, "beta"), "beta", "Beta skill");

    expect(await run(["node", "arsenal", "install", multiRoot, "--json"], runtime)).toBe(
      ExitCode.invalid,
    );
    expect(io.out + io.err).toContain("multiple skills");
    io.out = "";
    io.err = "";

    const duplicateRoot = await tempDir();
    await writeValidSkill(path.join(duplicateRoot, "first"), "same-id", "First copy");
    await writeValidSkill(path.join(duplicateRoot, "second"), "same-id", "Second copy");

    expect(await run(["node", "arsenal", "install", duplicateRoot, "--json"], runtime)).toBe(
      ExitCode.rejected,
    );
    expect(io.out + io.err).toContain("more than one skill named same-id");
    io.out = "";
    io.err = "";

    const mixedRoot = await tempDir();
    await writeValidSkill(path.join(mixedRoot, "good"), "good-skill", "Good skill");
    const brokenDir = path.join(mixedRoot, "broken");
    await mkdir(brokenDir, { recursive: true });
    await writeFile(path.join(brokenDir, "SKILL.md"), "not valid frontmatter\n", "utf8");

    expect(
      await run(
        ["node", "arsenal", "install", mixedRoot, "--skill", "good-skill", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const installed = JSON.parse(io.out) as {
      ok: boolean;
      warnings: string[];
      data: { id: string };
    };
    expect(installed.ok).toBe(true);
    expect(installed.data.id).toBe("good-skill");
    const warningText = installed.warnings.join(" ");
    expect(warningText).toContain("broken");
    expect(warningText).toContain("SKILL.md must start with YAML frontmatter");
  });

  it("imports every supported project skill with --all, without scanning unrelated folders", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await writeValidSkill(path.join(project, ".agents", "skills", "alpha"), "alpha", "Alpha skill");
    await writeValidSkill(path.join(project, ".claude", "skills", "beta"), "beta", "Beta skill");
    await writeValidSkill(path.join(project, "other", "gamma"), "gamma", "Ignored skill");

    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: {
        results: [
          { id: "alpha", status: "installed" },
          { id: "beta", status: "installed" },
        ],
      },
    });
    expect(
      await readFile(path.join(home, "library", "skills", "alpha", "SKILL.md"), "utf8"),
    ).toContain("Alpha skill");
    expect(
      await readFile(path.join(home, "library", "skills", "beta", "SKILL.md"), "utf8"),
    ).toContain("Beta skill");
    const lock = JSON.parse(
      await readFile(path.join(home, "library", "library.lock.json"), "utf8"),
    ) as { skills: Record<string, { source: { kind: string } }> };
    expect(Object.keys(lock.skills).sort()).toEqual(["alpha", "beta"]);
    expect(lock.skills["alpha"]?.source.kind).toBe("local");
    io.out = "";

    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      data: { results: [{ status: "unchanged" }, { status: "unchanged" }] },
    });
  });

  it.skipIf(process.platform === "win32")("imports a linked project skill directory", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "linked");
    await writeValidSkill(source, "linked", "Linked skill");
    const root = path.join(project, ".agents", "skills");
    await mkdir(root, { recursive: true });
    await symlink(source, path.join(root, "linked"), "dir");
    const { runtime, io } = capture(home, project);
    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({ data: { results: [{ id: "linked" }] } });
    expect(
      await readFile(path.join(home, "library", "skills", "linked", "SKILL.md"), "utf8"),
    ).toContain("Linked skill");
  });

  it("preflights duplicate ids and library conflicts before importing any project skills", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    await writeValidSkill(path.join(project, ".agents", "skills", "alpha"), "alpha", "Alpha skill");
    await writeValidSkill(path.join(project, ".claude", "skills", "alpha"), "alpha", "Other alpha");
    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.rejected,
    );
    expect(JSON.parse(io.out)).toMatchObject({ error: { code: "rejected" } });
    io.out = "";
    const { rm } = await import("node:fs/promises");
    await rm(path.join(project, ".claude"), { recursive: true });
    await writeValidSkill(path.join(project, ".agents", "skills", "beta"), "beta", "Project beta");
    const original = path.join(await tempDir(), "beta");
    await writeValidSkill(original, "beta", "Original beta");
    expect(await run(["node", "arsenal", "install", original, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(JSON.parse(io.out)).toMatchObject({ error: { code: "conflict" } });
    const lock = JSON.parse(
      await readFile(path.join(home, "library", "library.lock.json"), "utf8"),
    ) as { skills: Record<string, unknown> };
    expect(Object.keys(lock.skills)).toEqual(["beta"]);
    io.out = "";
    expect(await run(["node", "arsenal", "install", "--all", "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      data: { results: [{ id: "alpha" }, { id: "beta" }] },
    });
  });

  it("does not mistake a modified global copy for an unchanged project import", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(project, ".agents", "skills", "alpha");
    const { runtime, io } = capture(home, project);
    await writeValidSkill(source, "alpha", "Original skill");
    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    const globalFile = path.join(home, "library", "skills", "alpha", "SKILL.md");
    await writeFile(globalFile, "---\nname: alpha\ndescription: Modified skill\n---\n", "utf8");
    expect(await run(["node", "arsenal", "install", "--all", "--json"], runtime)).toBe(
      ExitCode.conflict,
    );
    expect(await readFile(globalFile, "utf8")).toContain("Modified skill");
    io.out = "";
    expect(await run(["node", "arsenal", "install", "--all", "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      data: { results: [{ id: "alpha", status: "installed" }] },
    });
    expect(await readFile(globalFile, "utf8")).toContain("Original skill");
  });

  it("rejects empty project imports and incompatible install flags", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const { runtime, io } = capture(home, project);
    for (const args of [
      ["install"],
      ["install", "--all"],
      ["install", "--all", "./source"],
      ["install", "--all", "--skill", "alpha"],
    ]) {
      expect(await run(["node", "arsenal", ...args, "--json"], runtime)).toBe(ExitCode.invalid);
      expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "invalid_arguments" } });
      io.out = "";
    }
  });
});
