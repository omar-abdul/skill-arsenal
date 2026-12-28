import { randomBytes } from "node:crypto";
import { cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";
import type { SkillFile } from "./skill-tree.js";
import { writeSkillTree } from "./skill-tree.js";

async function moveDirectory(source: string, destination: string): Promise<void> {
  try {
    await rename(source, destination);
  } catch (error: unknown) {
    if (!isNodeError(error, "EXDEV")) {
      throw error;
    }
    await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
    await rm(source, { recursive: true, force: true });
  }
}

/**
 * Stage a skill tree, then swap it into place. Restores the previous directory if the swap fails.
 *
 * The stage may live on another volume than the destination (Arsenal home on C:, project on D:),
 * so only the stage move may fall back to copying. The previous copy is parked beside the
 * destination, where a rename never crosses volumes.
 */
export async function publishSkillDirectory(
  tmpRoot: string,
  destination: string,
  files: readonly SkillFile[],
): Promise<void> {
  const token = randomBytes(6).toString("hex");
  const stage = path.join(tmpRoot, `skill-${token}`);
  await writeSkillTree(stage, files);
  const parent = path.dirname(destination);
  await mkdir(parent, { recursive: true });

  let backup: string | undefined;
  try {
    await lstat(destination);
    backup = path.join(parent, `.${path.basename(destination)}.arsenal-previous-${token}`);
    await rename(destination, backup);
  } catch (error: unknown) {
    backup = undefined;
    if (!isNodeError(error, "ENOENT")) {
      await rm(stage, { recursive: true, force: true });
      throw error;
    }
  }

  try {
    await moveDirectory(stage, destination);
  } catch (error: unknown) {
    // Whatever is at the destination now is a partial copy of the stage, never user content:
    // the previous directory was moved to the backup above.
    await rm(destination, { recursive: true, force: true }).catch(() => undefined);
    if (backup !== undefined) {
      await rename(backup, destination).catch(() => undefined);
    }
    await rm(stage, { recursive: true, force: true });
    throw error;
  }

  if (backup !== undefined) {
    await rm(backup, { recursive: true, force: true });
  }
}
