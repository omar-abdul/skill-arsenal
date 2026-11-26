import { lstat } from "node:fs/promises";
import path from "node:path";
import { conflict, invalidArguments, isNodeError } from "../domain/errors.js";
import type { LibraryLock, LibrarySkillRecord } from "../domain/schemas.js";
import { assertInsideRoot } from "../security/paths.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";
import { publishSkillDirectory } from "../storage/publish.js";
import { withLock } from "../storage/lock.js";
import { writeJsonAtomic } from "../storage/json.js";
import { discoverLocalSkills, selectDiscoveredSkill } from "../library/discover.js";
import { parseSkillDocument, skillDocumentPath } from "../library/frontmatter.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { readUtf8File } from "../storage/skill-tree.js";

export type InstallStatus = "installed" | "unchanged";

export type InstallResult = {
  id: string;
  status: InstallStatus;
  contentHash: string;
  warnings: string[];
};

function sameLocalRecord(
  record: LibrarySkillRecord | undefined,
  contentHash: string,
  license: string | undefined,
): boolean {
  if (
    record === undefined ||
    record.source.kind !== "local" ||
    record.contentHash !== contentHash
  ) {
    return false;
  }
  return record.license === license;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

export async function installLocalSkill(input: {
  home: string;
  source: string;
  skillId?: string;
  replace: boolean;
}): Promise<InstallResult> {
  if (input.source.includes("://") || input.source.startsWith("git@")) {
    throw invalidArguments("Git install is not implemented yet. Pass a local directory.");
  }
  const layout = await ensureLibrary(input.home);
  const sourceRoot = path.resolve(input.source);
  const discovered = await discoverLocalSkills(sourceRoot);
  const selected = selectDiscoveredSkill(discovered, input.skillId);
  const document = parseSkillDocument(await readUtf8File(skillDocumentPath(selected.directory)));
  const files = await readSkillTree(selected.directory);
  const contentHash = hashSkillTree(files);
  const destination = assertInsideRoot(
    layout.skillsRoot,
    path.join(layout.skillsRoot, document.id),
  );

  return withLock(layout.libraryLockPath, async () => {
    const lock = await readLibraryLock(layout);
    const current = lock.skills[document.id];
    const warnings: string[] = [];
    const destinationReady = await pathExists(destination);
    if (current !== undefined && current.contentHash !== contentHash && !input.replace) {
      throw conflict(
        `Global skill ${document.id} already exists with different content. Pass --replace to overwrite it.`,
      );
    }
    if (destinationReady && sameLocalRecord(current, contentHash, document.license)) {
      return { id: document.id, status: "unchanged", contentHash, warnings };
    }

    if (current === undefined || current.contentHash !== contentHash) {
      await publishSkillDirectory(layout.tmpRoot, destination, files);
    }

    const next: LibraryLock = {
      schemaVersion: 1,
      skills: { ...lock.skills },
    };
    const record: LibrarySkillRecord = {
      source: { kind: "local" },
      contentHash,
    };
    if (document.license !== undefined) {
      record.license = document.license;
    }
    next.skills[document.id] = record;
    await writeJsonAtomic(layout.lockfilePath, next);
    if (current !== undefined && current.contentHash === contentHash) {
      warnings.push("Recorded the existing skill in library.lock.json.");
      return { id: document.id, status: "unchanged", contentHash, warnings };
    }
    return { id: document.id, status: "installed", contentHash, warnings };
  });
}
