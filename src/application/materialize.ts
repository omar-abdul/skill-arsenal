import { lstat } from "node:fs/promises";
import path from "node:path";
import { conflict, isNodeError, rejected } from "../domain/errors.js";
import type { LibraryLock, LibrarySkillRecord } from "../domain/schemas.js";
import type { SkillDocument } from "../library/frontmatter.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { writeLibraryCatalog } from "../library/catalog.js";
import { scanSkillDirectory } from "../library/scan.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";
import { assertInsideRoot } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { publishSkillDirectory } from "../storage/publish.js";
import type { SkillFile } from "../storage/skill-tree.js";
import { writeJsonAtomic } from "../storage/json.js";

export type InstallStatus = "installed" | "unchanged";

export type InstallResult = {
  id: string;
  status: InstallStatus;
  contentHash: string;
  source: LibrarySkillRecord["source"];
  warnings: string[];
};

function recordsMatch(current: LibrarySkillRecord | undefined, next: LibrarySkillRecord): boolean {
  return current !== undefined && JSON.stringify(current) === JSON.stringify(next);
}

async function pathExists(target: string): Promise<boolean> {
  try {
    const info = await lstat(target);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw rejected(`Global skill destination is not a regular directory: ${target}`);
    }
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

export async function materializeSkill(input: {
  home: string;
  document: SkillDocument;
  files: readonly SkillFile[];
  contentHash: string;
  record: LibrarySkillRecord;
  replace: boolean;
}): Promise<InstallResult> {
  const layout = await ensureLibrary(input.home);
  const destination = assertInsideRoot(
    layout.skillsRoot,
    path.join(layout.skillsRoot, input.document.id),
  );

  return withLock(layout.libraryLockPath, async () => {
    const lock = await readLibraryLock(layout);
    const current = lock.skills[input.document.id];
    const warnings: string[] = [];
    const destinationReady = await pathExists(destination);
    const existingHash = destinationReady ? hashSkillTree(await readSkillTree(destination)) : null;
    if (
      !input.replace &&
      ((current !== undefined && current.contentHash !== input.contentHash) ||
        (destinationReady && (current === undefined || existingHash !== input.contentHash)))
    ) {
      throw conflict(
        `Global skill ${input.document.id} already exists with different content or unmanaged files. Pass --replace to overwrite it.`,
      );
    }
    if (
      destinationReady &&
      existingHash === input.contentHash &&
      recordsMatch(current, input.record)
    ) {
      await writeLibraryCatalog(layout, (await scanSkillDirectory(layout.skillsRoot)).skills);
      return {
        id: input.document.id,
        status: "unchanged",
        contentHash: input.contentHash,
        source: input.record.source,
        warnings,
      };
    }

    if (!destinationReady || existingHash !== input.contentHash) {
      await publishSkillDirectory(layout.tmpRoot, destination, input.files);
    }

    const next: LibraryLock = {
      schemaVersion: 1,
      skills: { ...lock.skills, [input.document.id]: input.record },
    };
    await writeJsonAtomic(layout.lockfilePath, next);
    await writeLibraryCatalog(layout, (await scanSkillDirectory(layout.skillsRoot)).skills);
    const status: InstallStatus =
      current !== undefined &&
      current.contentHash === input.contentHash &&
      existingHash === input.contentHash
        ? "unchanged"
        : "installed";
    if (status === "unchanged") {
      warnings.push("Recorded the existing skill in library.lock.json.");
    }
    return {
      id: input.document.id,
      status,
      contentHash: input.contentHash,
      source: input.record.source,
      warnings,
    };
  });
}
