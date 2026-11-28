import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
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
});
