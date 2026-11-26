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
    await cp(source, destination, { recursive: true });
    await rm(source, { recursive: true, force: true });
  }
}

/** Stage a skill tree, then swap it into place. Restores the previous directory if the swap fails. */
export async function publishSkillDirectory(
  tmpRoot: string,
  destination: string,
  files: readonly SkillFile[],
): Promise<void> {
  const stage = path.join(tmpRoot, `skill-${randomBytes(6).toString("hex")}`);
  await writeSkillTree(stage, files);
  await mkdir(path.dirname(destination), { recursive: true });

  let backup: string | undefined;
  try {
    await lstat(destination);
    backup = `${stage}-previous`;
    await rename(destination, backup);
  } catch (error: unknown) {
    if (!isNodeError(error, "ENOENT")) {
      await rm(stage, { recursive: true, force: true });
      throw error;
    }
  }

  try {
    await moveDirectory(stage, destination);
  } catch (error: unknown) {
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
