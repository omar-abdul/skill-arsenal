import type { LibraryIndex } from "../domain/schemas.js";
import { libraryIndexSchema } from "../domain/schemas.js";
import type { LibraryLayout } from "../storage/home.js";
import { writeJsonAtomic } from "../storage/json.js";
import { withLock } from "../storage/lock.js";
import { scanSkillDirectory, type ScannedSkill } from "./scan.js";

export type { LibraryIndex };

function indexDocument(skills: readonly ScannedSkill[]): LibraryIndex {
  return {
    schemaVersion: 1,
    skills: skills.map((skill) => ({
      id: skill.id,
      name: skill.id,
      description: skill.description,
      tags: skill.tags,
      contentHash: skill.contentHash,
    })),
  };
}

/** Rewrite the discovery index from the skill directories currently on disk. */
export async function writeLibraryIndex(
  layout: LibraryLayout,
  skills: readonly ScannedSkill[],
): Promise<LibraryIndex> {
  const index = indexDocument(skills);
  libraryIndexSchema.parse(index);
  await writeJsonAtomic(layout.indexPath, index);
  return index;
}

export async function refreshLibraryIndex(layout: LibraryLayout): Promise<{
  skills: ScannedSkill[];
  warnings: string[];
}> {
  return withLock(layout.libraryLockPath, async () => {
    const scanned = await scanSkillDirectory(layout.skillsRoot);
    await writeLibraryIndex(layout, scanned.skills);
    return scanned;
  });
}
