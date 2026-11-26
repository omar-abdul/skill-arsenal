import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import type { LibrarySkillRecord } from "../domain/schemas.js";
import { cloneGitRepository } from "../git/clone.js";
import { discoverLocalSkills, selectDiscoveredSkill } from "../library/discover.js";
import { parseSkillDocument, skillDocumentPath } from "../library/frontmatter.js";
import { ensureLibrary } from "../library/store.js";
import { portableRelative } from "../security/paths.js";
import { hashSkillTree, readSkillTree, readUtf8File } from "../storage/skill-tree.js";
import { materializeSkill, type InstallResult } from "./materialize.js";

export async function installGitSkill(input: {
  home: string;
  url: string;
  ref?: string;
  skillId?: string;
  replace: boolean;
}): Promise<InstallResult> {
  const layout = await ensureLibrary(input.home);
  const token = randomBytes(6).toString("hex");
  const cloneRoot = path.join(layout.tmpRoot, `clone-${token}`);
  const hooksPath = path.join(layout.tmpRoot, `hooks-${token}`);
  try {
    const resolved = await cloneGitRepository({
      url: input.url,
      destination: cloneRoot,
      hooksPath,
      ...(input.ref !== undefined ? { ref: input.ref } : {}),
    });
    const discovered = await discoverLocalSkills(cloneRoot);
    const selected = selectDiscoveredSkill(discovered.skills, input.skillId);
    const document = parseSkillDocument(await readUtf8File(skillDocumentPath(selected.directory)));
    const files = await readSkillTree(selected.directory);
    const contentHash = hashSkillTree(files);
    const relativePath =
      path.resolve(selected.directory) === path.resolve(cloneRoot)
        ? undefined
        : portableRelative(cloneRoot, selected.directory);
    const source: LibrarySkillRecord["source"] =
      relativePath === undefined
        ? { kind: "git", url: input.url, ref: resolved.ref, revision: resolved.revision }
        : {
            kind: "git",
            url: input.url,
            path: relativePath,
            ref: resolved.ref,
            revision: resolved.revision,
          };
    const record: LibrarySkillRecord = { source, contentHash };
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
  } finally {
    await rm(cloneRoot, { recursive: true, force: true });
    await rm(hooksPath, { recursive: true, force: true });
  }
}
