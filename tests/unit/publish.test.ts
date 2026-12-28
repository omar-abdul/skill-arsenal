import type * as FsPromises from "node:fs/promises";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Two "volumes": a rename whose source and destination sit under different roots fails with
// EXDEV, as it does between drives on Windows or mounts on Unix.
const volumes: string[] = [];

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  const volumeOf = (target: string): string | undefined =>
    volumes.find((root) => path.resolve(target).startsWith(root + path.sep));
  return {
    ...actual,
    rename: async (from: string, to: string): Promise<void> => {
      if (volumeOf(from) !== volumeOf(to)) {
        throw Object.assign(new Error("EXDEV: cross-device link not permitted"), {
          code: "EXDEV",
        });
      }
      await actual.rename(from, to);
    },
  };
});

const { publishSkillDirectory } = await import("../../src/storage/publish.js");

afterEach(async () => {
  await Promise.all(volumes.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function volume(): Promise<string> {
  const root = path.resolve(await mkdtemp(path.join(tmpdir(), "arsenal-volume-")));
  volumes.push(root);
  return root;
}

const files = (body: string) => [
  { relativePath: "SKILL.md", bytes: Buffer.from(body), executable: false },
];

describe("publishSkillDirectory", () => {
  it("replaces an existing copy when the stage is on another volume", async () => {
    const home = await volume();
    const project = await volume();
    const destination = path.join(project, ".agents", "skills", "demo");
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, "SKILL.md"), "old");
    await writeFile(path.join(destination, "stale.md"), "stale");

    await publishSkillDirectory(home, destination, files("new"));

    expect(await readFile(path.join(destination, "SKILL.md"), "utf8")).toBe("new");
    expect(await readdir(destination)).toEqual(["SKILL.md"]);
    // No backup or stage is left behind on either volume.
    expect(await readdir(path.dirname(destination))).toEqual(["demo"]);
    expect(await readdir(home)).toEqual([]);
  });

  it("creates a new copy across volumes", async () => {
    const home = await volume();
    const project = await volume();
    const destination = path.join(project, "skills", "demo");

    await publishSkillDirectory(home, destination, files("fresh"));

    expect(await readFile(path.join(destination, "SKILL.md"), "utf8")).toBe("fresh");
  });
});
