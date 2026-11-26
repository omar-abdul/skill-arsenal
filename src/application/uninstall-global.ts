import path from "node:path";
import { notFound } from "../domain/errors.js";
import { assertSkillId } from "../domain/skill-id.js";
import type { LibraryLock } from "../domain/schemas.js";
import { ensureLibrary, readLibraryLock, writeLibraryLock } from "../library/store.js";
import { writeLibraryCatalog } from "../library/catalog.js";
import { scanSkillDirectory } from "../library/scan.js";
import { assertInsideRoot } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { removeSkillDirectory } from "../storage/remove-tree.js";

export async function uninstallGlobalSkill(input: {
  home: string;
  skillId: string;
}): Promise<{ id: string; status: "removed" }> {
  const id = assertSkillId(input.skillId);
  const layout = await ensureLibrary(input.home);
  const destination = assertInsideRoot(layout.skillsRoot, path.join(layout.skillsRoot, id));
  return withLock(layout.libraryLockPath, async () => {
    const lock = await readLibraryLock(layout);
    const recorded = lock.skills[id] !== undefined;
    const removed = await removeSkillDirectory(layout.skillsRoot, destination);
    if (!recorded && !removed) {
      throw notFound(`Global skill ${id} was not found.`);
    }
    if (recorded) {
      const skills = { ...lock.skills };
      delete skills[id];
      const next: LibraryLock = { schemaVersion: 1, skills };
      await writeLibraryLock(layout, next);
    }
    await writeLibraryCatalog(layout, (await scanSkillDirectory(layout.skillsRoot)).skills);
    return { id, status: "removed" };
  });
}
