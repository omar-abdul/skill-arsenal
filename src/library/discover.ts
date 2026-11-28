import { lstat, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { ArsenalError, invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { skillLimits } from "../security/limits.js";
import { portableRelative } from "../security/paths.js";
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

export type DiscoverLocalSkillsResult = {
  skills: DiscoveredSkill[];
  warnings: string[];
};

export async function discoverLocalSkills(sourceRoot: string): Promise<DiscoverLocalSkillsResult> {
  const warnings: string[] = [];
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
    const resolved = await realpath(sourceRoot);
    const resolvedInfo = await lstat(resolved);
    if (!resolvedInfo.isDirectory()) {
      throw invalidArguments("Install a local directory. Git URLs are not implemented yet.");
    }
  } else if (!rootInfo.isDirectory()) {
    throw invalidArguments("Install a local directory. Git URLs are not implemented yet.");
  }

  const ownSkill = skillDocumentPath(sourceRoot);
  try {
    const info = await lstat(ownSkill);
    if (info.isSymbolicLink()) {
      throw rejected("SKILL.md must not be a symlink.");
    }
    if (info.isFile()) {
      return {
        skills: [{ id: await readId(sourceRoot), directory: sourceRoot }],
        warnings,
      };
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
          try {
            found.push({ id: await readId(next), directory: next });
          } catch (error: unknown) {
            if (!(error instanceof ArsenalError && error.code === "rejected")) {
              throw error;
            }
            const message = error instanceof Error ? error.message : "invalid skill";
            const relative = portableRelative(sourceRoot, next);
            warnings.push(`Skipped ${relative}: ${message}`);
          }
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
  return { skills: found, warnings };
}

export function selectDiscoveredSkill(
  skills: readonly DiscoveredSkill[],
  requestedId: string | undefined,
): DiscoveredSkill {
  if (skills.length === 0) {
    throw invalidArguments("No SKILL.md files were found in the source directory.");
  }
  if (requestedId === undefined) {
    const uniqueIds = [...new Set(skills.map((skill) => skill.id))].sort();
    if (uniqueIds.length > 1) {
      throw invalidArguments(
        `Source contains multiple skills (${uniqueIds.join(", ")}). Pass --skill <id>.`,
      );
    }
    if (skills.length > 1) {
      throw rejected(`Source contains more than one skill named ${uniqueIds[0]}.`);
    }
    const only = skills[0];
    if (only === undefined) {
      throw invalidArguments("No SKILL.md files were found in the source directory.");
    }
    return only;
  }
  const matches = skills.filter((skill) => skill.id === requestedId);
  if (matches.length === 0) {
    throw invalidArguments(`Skill ${requestedId} was not found in the source directory.`);
  }
  if (matches.length > 1) {
    throw rejected(`Source contains more than one skill named ${requestedId}.`);
  }
  return matches[0]!;
}
