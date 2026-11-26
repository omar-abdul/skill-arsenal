import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const description =
  "Use this when building SvelteKit apps.\nIt covers load functions: forms, endpoints, and  two spaces.";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-registry-"));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("library registry", () => {
  it("stores the SKILL.md description unchanged", async () => {
    const home = await tempDir();
    const project = await tempDir();
    const source = path.join(await tempDir(), "sveltekit");
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(source, "SKILL.md"),
      `---\nname: sveltekit\ndescription: |-\n  Use this when building SvelteKit apps.\n  It covers load functions: forms, endpoints, and  two spaces.\n---\n\n# SvelteKit\n`,
      "utf8",
    );
    const io = { out: "", err: "" };
    const runtime: Runtime = {
      cwd: project,
      env: { ARSENAL_HOME: home },
      stdout: (text) => {
        io.out += text;
      },
      stderr: (text) => {
        io.err += text;
      },
    };

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const registry = JSON.parse(
      await readFile(path.join(home, "library", "registry.json"), "utf8"),
    ) as {
      name: string;
      skills: {
        id: string;
        name: string;
        description: string;
        source: { kind: string; path: string };
      }[];
    };
    expect(registry.name).toBe("personal");
    expect(registry.skills).toEqual([
      expect.objectContaining({
        id: "sveltekit",
        name: "sveltekit",
        description,
        source: { kind: "local", path: "skills/sveltekit" },
      }),
    ]);
    const index = JSON.parse(await readFile(path.join(home, "cache", "index.json"), "utf8")) as {
      skills: { description: string }[];
    };
    expect(index.skills[0]?.description).toBe(description);

    io.out = "";
    expect(await run(["node", "arsenal", "list", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      data: { skills: [{ id: "sveltekit", description }] },
    });
  });
});
