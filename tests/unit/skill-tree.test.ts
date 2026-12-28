import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readSkillTree, readSkillTreeForInstall } from "../../src/storage/skill-tree.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-tree-"));
  directories.push(directory);
  return directory;
}

/** Colliding names can only be created where the filesystem is case-sensitive. */
async function caseSensitive(directory: string): Promise<boolean> {
  const probe = path.join(directory, "case-probe");
  await writeFile(probe, "");
  try {
    await access(path.join(directory, "CASE-PROBE"));
    return false;
  } catch {
    return true;
  } finally {
    await rm(probe);
  }
}

describe("readSkillTree", () => {
  it("rejects sibling names that differ only by case", async (context) => {
    const skill = await tempDir();
    if (!(await caseSensitive(skill))) {
      context.skip();
    }
    await writeFile(path.join(skill, "SKILL.md"), "---\nname: demo\ndescription: d\n---\n");
    await mkdir(path.join(skill, "references"));
    await writeFile(path.join(skill, "references", "notes.md"), "one");
    await writeFile(path.join(skill, "references", "Notes.md"), "two");

    await expect(readSkillTree(skill)).rejects.toThrow(/collide/);
    await expect(readSkillTreeForInstall(skill, await tempDir())).rejects.toThrow(/collide/);
  });
});
