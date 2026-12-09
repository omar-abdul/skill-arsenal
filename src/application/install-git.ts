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

/**
 * Provenance for a Git install. A file:// URL names a folder on this machine only, so it is
 * recorded like a local folder copy: the files and content hash are what matter, and installing
 * the skill again from a portable URL records that URL instead.
 */
export function librarySourceForGit(input: {
  url: string;
  path?: string;
  ref: string;
  revision: string;
}): LibrarySkillRecord["source"] {
  if (input.url.toLowerCase().startsWith("file:")) {
    return { kind: "local" };
  }
  return {
    kind: "git",
    url: input.url,
    ...(input.path === undefined ? {} : { path: input.path }),
    ref: input.ref,
    revision: input.revision,
  };
}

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
    const source = librarySourceForGit({
      url: input.url,
      ...(relativePath === undefined ? {} : { path: relativePath }),
      ref: resolved.ref,
      revision: resolved.revision,
    });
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
    const localWarning =
      source.kind === "local"
        ? [
            "Recorded as a local copy: a file:// URL only exists on this machine. Install from an https or ssh URL to make it updatable.",
          ]
        : [];
    return { ...result, warnings: [...discovered.warnings, ...localWarning, ...result.warnings] };
  } finally {
    await rm(cloneRoot, { recursive: true, force: true });
    await rm(hooksPath, { recursive: true, force: true });
  }
}
