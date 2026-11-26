import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { skillLimits } from "../security/limits.js";
import { parseSkillDocument, skillDocumentPath } from "./frontmatter.js";
import { readUtf8File } from "../storage/skill-tree.js";

const skippedDirectories = new Set([".git", "node_modules", ".arsenal"]);

export type DiscoveredSkill = {
  id: string;
  directory: string;
};

async function readId(directory: string): Promise<string> {
  const document = parseSkillDocument(await readUtf8File(skillDocumentPath(directory)));
  return document.id;
}

export async function discoverLocalSkills(sourceRoot: string): Promise<DiscoveredSkill[]> {
  let rootInfo;
  try {
    rootInfo = await lstat(sourceRoot);
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      throw invalidArguments(`Source directory does not exist: ${sourceRoot}`);
    }
    throw error;
  }
  if (rootInfo.isSymbolicLink()) {
    throw rejected("Source must not be a symlink.");
  }
  if (!rootInfo.isDirectory()) {
    throw invalidArguments("Install a local directory. Git URLs are not implemented yet.");
  }

  const ownSkill = skillDocumentPath(sourceRoot);
  try {
    const info = await lstat(ownSkill);
    if (info.isSymbolicLink()) {
      throw rejected("SKILL.md must not be a symlink.");
    }
    if (info.isFile()) {
      return [{ id: await readId(sourceRoot), directory: sourceRoot }];
    }
  } catch (error: unknown) {
    if (!isNodeError(error, "ENOENT")) {
      throw error;
    }
  }

  const found: DiscoveredSkill[] = [];
  async function walk(directory: string, depth: number): Promise<void> {
    if (depth > skillLimits.maxDepth) {
      return;
    }
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink() || skippedDirectories.has(entry.name)) {
        continue;
      }
      if (!entry.isDirectory()) {
        continue;
      }
      const next = path.join(directory, entry.name);
      const skillFile = skillDocumentPath(next);
      try {
        const info = await lstat(skillFile);
        if (info.isFile() && !info.isSymbolicLink()) {
          found.push({ id: await readId(next), directory: next });
          continue;
        }
      } catch (error: unknown) {
        if (!isNodeError(error, "ENOENT")) {
          throw error;
        }
      }
      await walk(next, depth + 1);
    }
  }

  await walk(sourceRoot, 0);
  found.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const ids = new Set<string>();
  for (const skill of found) {
    if (ids.has(skill.id)) {
      throw rejected(`Source contains more than one skill named ${skill.id}.`);
    }
    ids.add(skill.id);
  }
  return found;
}

export function selectDiscoveredSkill(
  skills: readonly DiscoveredSkill[],
  requestedId: string | undefined,
): DiscoveredSkill {
  if (skills.length === 0) {
    throw invalidArguments("No SKILL.md files were found in the source directory.");
  }
  if (requestedId === undefined) {
    if (skills.length !== 1) {
      const names = skills.map((skill) => skill.id).join(", ");
      throw invalidArguments(`Source contains multiple skills (${names}). Pass --skill <id>.`);
    }
    const only = skills[0];
    if (only === undefined) {
      throw invalidArguments("No SKILL.md files were found in the source directory.");
    }
    return only;
  }
  const match = skills.find((skill) => skill.id === requestedId);
  if (match === undefined) {
    throw invalidArguments(`Skill ${requestedId} was not found in the source directory.`);
  }
  return match;
}
