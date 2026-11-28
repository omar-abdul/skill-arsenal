import { realpath } from "node:fs/promises";
import path from "node:path";
import { invalidArguments } from "../domain/errors.js";
import type { LibrarySkillRecord } from "../domain/schemas.js";
import { discoverLocalSkills, selectDiscoveredSkill } from "../library/discover.js";
import { parseSkillDocument, skillDocumentPath } from "../library/frontmatter.js";
import { resolveSkillsLockProvenance } from "../library/skills-lock.js";
import { hashSkillTree, readSkillTreeForInstall, readUtf8File } from "../storage/skill-tree.js";
import { gitCloneUrl } from "../git/source.js";
import { materializeSkill, type InstallResult } from "./materialize.js";

export type { InstallResult, InstallStatus } from "./materialize.js";

export async function installLocalSkill(input: {
  home: string;
  source: string;
  skillId?: string;
  replace: boolean;
}): Promise<InstallResult> {
  if (gitCloneUrl(input.source) !== null) {
    throw invalidArguments("Pass a local directory to install files, or a Git URL to clone.");
  }
  const userSuppliedPath = path.resolve(input.source);
  const discovered = await discoverLocalSkills(userSuppliedPath);
  const selected = selectDiscoveredSkill(discovered.skills, input.skillId);
  const resolvedSkillDirectory = await realpath(selected.directory);
  const document = parseSkillDocument(await readUtf8File(skillDocumentPath(selected.directory)));
  const files = await readSkillTreeForInstall(selected.directory, input.home);
  const contentHash = hashSkillTree(files);

  const provenance = await resolveSkillsLockProvenance({
    userSuppliedPath,
    resolvedSkillDirectory,
    skillId: selected.id,
  });

  const record: LibrarySkillRecord = {
    source: provenance.source ?? { kind: "local" },
    contentHash,
  };
  if (document.license !== undefined) {
    record.license = document.license;
  }
  const result = await materializeSkill({
    home: input.home,
    document,
    files,
    contentHash,
    record,
    replace: input.replace,
  });
  return {
    ...result,
    warnings: [...discovered.warnings, ...provenance.warnings, ...result.warnings],
  };
}
