import { readdir } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";
import { assertSkillId } from "../domain/skill-id.js";
import { parseSkillDocument, type SkillDocument, skillDocumentPath } from "./frontmatter.js";
import { hashSkillTree, readSkillTree, readUtf8File } from "../storage/skill-tree.js";

export type ScannedSkill = SkillDocument & {
  directory: string;
  contentHash: string;
};

export async function scanSkillDirectory(skillsRoot: string): Promise<{
  skills: ScannedSkill[];
  warnings: string[];
}> {
  const skills: ScannedSkill[] = [];
  const warnings: string[] = [];
  let entries;
  try {
    entries = await readdir(skillsRoot, { withFileTypes: true });
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return { skills, warnings };
    }
    throw error;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      continue;
    }
    const directory = path.join(skillsRoot, entry.name);
    try {
      assertSkillId(entry.name);
      const document = parseSkillDocument(await readUtf8File(skillDocumentPath(directory)));
      if (document.id !== entry.name) {
        warnings.push(`Skipped ${entry.name} because its frontmatter name is ${document.id}.`);
        continue;
      }
      const files = await readSkillTree(directory);
      skills.push({
        ...document,
        directory,
        contentHash: hashSkillTree(files),
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "invalid skill";
      warnings.push(`Skipped ${entry.name}: ${message}`);
    }
  }

  skills.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return { skills, warnings };
}
