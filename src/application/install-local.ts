import path from "node:path";
import { invalidArguments } from "../domain/errors.js";
import type { LibrarySkillRecord } from "../domain/schemas.js";
import { discoverLocalSkills, selectDiscoveredSkill } from "../library/discover.js";
import { parseSkillDocument, skillDocumentPath } from "../library/frontmatter.js";
import { hashSkillTree, readSkillTree, readUtf8File } from "../storage/skill-tree.js";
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
  const sourceRoot = path.resolve(input.source);
  const discovered = await discoverLocalSkills(sourceRoot);
  const selected = selectDiscoveredSkill(discovered.skills, input.skillId);
  const document = parseSkillDocument(await readUtf8File(skillDocumentPath(selected.directory)));
  const files = await readSkillTree(selected.directory);
  const contentHash = hashSkillTree(files);
  const record: LibrarySkillRecord = {
    source: { kind: "local" },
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
  return { ...result, warnings: [...discovered.warnings, ...result.warnings] };
}
