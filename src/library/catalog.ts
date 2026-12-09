import { readFile } from "node:fs/promises";
import { isNodeError, rejected } from "../domain/errors.js";
import {
  libraryIndexSchema,
  registrySchema,
  type LibraryIndex,
  type Registry,
} from "../domain/schemas.js";
import { assertPortableRelative } from "../security/paths.js";
import { skillLimits } from "../security/limits.js";
import type { LibraryLayout } from "../storage/home.js";
import { serializeJson, writeJsonAtomic } from "../storage/json.js";
import { withLock } from "../storage/lock.js";
import { scanSkillDirectory, type ScannedSkill } from "./scan.js";

const personalRegistryName = "personal";

function discoveryIndex(skills: readonly ScannedSkill[]): LibraryIndex {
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

/** Published catalog. Descriptions are the SKILL.md frontmatter, and paths stay inside this library. */
export function personalRegistry(skills: readonly ScannedSkill[]): Registry {
  const seen = new Set<string>();
  const entries: Registry["skills"] = [];
  for (const skill of skills) {
    if (seen.has(skill.id)) {
      throw rejected(`Registry contains more than one skill named ${skill.id}.`);
    }
    seen.add(skill.id);
    const entry: Registry["skills"][number] = {
      id: skill.id,
      name: skill.id,
      description: skill.description,
      tags: skill.tags,
      source: { kind: "local", path: assertPortableRelative(`skills/${skill.id}`) },
    };
    if (skill.license !== undefined) {
      entry.license = skill.license;
    }
    entries.push(entry);
  }
  return {
    schemaVersion: 1,
    name: personalRegistryName,
    skills: entries,
  };
}

export async function writeLibraryCatalog(
  layout: LibraryLayout,
  skills: readonly ScannedSkill[],
): Promise<void> {
  if (skills.length > skillLimits.maxCatalogEntries) {
    throw rejected(`Registry has more than ${skillLimits.maxCatalogEntries} skills.`);
  }
  const registry = personalRegistry(skills);
  registrySchema.parse(registry);
  await writeJsonAtomic(layout.registryPath, registry);
  await writeLibraryIndex(layout, skills);
}

/** True when registry.json on disk is exactly what writeLibraryCatalog would write. */
export async function libraryCatalogIsCurrent(
  layout: LibraryLayout,
  skills: readonly ScannedSkill[],
): Promise<boolean> {
  let current: string;
  try {
    current = await readFile(layout.registryPath, "utf8");
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
  return current === serializeJson(personalRegistry(skills));
}

export async function writeLibraryIndex(
  layout: LibraryLayout,
  skills: readonly ScannedSkill[],
): Promise<void> {
  const index = discoveryIndex(skills);
  libraryIndexSchema.parse(index);
  await writeJsonAtomic(layout.indexPath, index);
}

export async function refreshLibraryCatalog(layout: LibraryLayout): Promise<{
  skills: ScannedSkill[];
  warnings: string[];
}> {
  return withLock(layout.libraryLockPath, async () => {
    const scanned = await scanSkillDirectory(layout.skillsRoot);
    await writeLibraryCatalog(layout, scanned.skills);
    return scanned;
  });
}
