import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { projectSkillRoots } from "../agents/adapters.js";
import { conflict, invalidArguments, isNodeError, rejected } from "../domain/errors.js";
import { discoverLocalSkills, type DiscoveredSkill } from "../library/discover.js";
import { skillDocumentPath } from "../library/frontmatter.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { hashSkillTree, readSkillTree, readSkillTreeForInstall } from "../storage/skill-tree.js";
import { installLocalSkill, type InstallResult } from "./install-local.js";

/** Import only known project skill roots, never an arbitrary recursive project tree. */
export async function installProjectSkills(input: {
  home: string;
  projectDir: string;
  replace: boolean;
}): Promise<{ results: InstallResult[]; warnings: string[] }> {
  const skills: DiscoveredSkill[] = [];
  const warnings: string[] = [];
  for (const root of projectSkillRoots(input.projectDir)) {
    let info;
    try {
      info = await lstat(root);
    } catch (error: unknown) {
      if (isNodeError(error, "ENOENT")) continue;
      throw error;
    }
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw rejected(`Project skill root is not a regular directory: ${root}`);
    }
    const discovered = await discoverLocalSkills(root);
    skills.push(...discovered.skills);
    warnings.push(
      ...discovered.warnings.map(
        (warning) => `${path.relative(input.projectDir, root)}: ${warning}`,
      ),
    );
    // Project skills may themselves be symlinks. Follow only direct links to skill
    // directories; the import reader still validates every file and its target.
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isSymbolicLink()) continue;
      const directory = path.join(root, entry.name);
      let skillFile;
      try {
        skillFile = await lstat(skillDocumentPath(directory));
      } catch (error: unknown) {
        if (isNodeError(error, "ENOENT")) continue;
        throw error;
      }
      if (skillFile.isFile()) {
        const linked = await discoverLocalSkills(directory);
        skills.push(...linked.skills);
        warnings.push(...linked.warnings);
      }
    }
  }
  if (skills.length === 0) {
    throw invalidArguments(
      "No project skills found in supported agent skill directories (.agents/skills, .claude/skills).",
    );
  }
  const seen = new Map<string, string>();
  for (const skill of skills) {
    const previous = seen.get(skill.id.toLowerCase());
    if (previous !== undefined) {
      throw rejected(
        `Duplicate project skill ${skill.id}: ${previous} and ${skill.directory}. Import one at a time instead.`,
      );
    }
    seen.set(skill.id.toLowerCase(), skill.directory);
  }
  skills.sort((left, right) => left.id.localeCompare(right.id, "en"));

  // Validate all copies and check existing library conflicts before publishing any skill.
  const layout = await ensureLibrary(input.home);
  const lock = await readLibraryLock(layout);
  for (const skill of skills) {
    const files = await readSkillTreeForInstall(skill.directory, input.home);
    const current = lock.skills[skill.id];
    const incomingHash = hashSkillTree(files);
    const destination = path.join(layout.skillsRoot, skill.id);
    let existingHash: string | null = null;
    try {
      const info = await lstat(destination);
      if (!info.isDirectory() || info.isSymbolicLink()) {
        throw rejected(`Global skill destination is not a regular directory: ${destination}`);
      }
      existingHash = hashSkillTree(await readSkillTree(destination));
    } catch (error: unknown) {
      if (!isNodeError(error, "ENOENT")) throw error;
    }
    if (
      !input.replace &&
      ((current !== undefined && current.contentHash !== incomingHash) ||
        (existingHash !== null && (current === undefined || existingHash !== incomingHash)))
    ) {
      throw conflict(
        `Global skill ${skill.id} already exists with different content or unmanaged files. Pass --replace to overwrite it.`,
      );
    }
  }

  const results: InstallResult[] = [];
  for (const skill of skills) {
    const result = await installLocalSkill({
      home: input.home,
      source: skill.directory,
      replace: input.replace,
    });
    results.push(result);
    warnings.push(...result.warnings);
  }
  return { results, warnings };
}
