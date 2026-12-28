import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { ArsenalError } from "../domain/errors.js";
import { projectLockSchema, type ProjectLock } from "../domain/schemas.js";
import { readJsonSchema, writeJsonAtomic } from "../storage/json.js";

export function projectLockPath(projectDir: string): string {
  return path.join(projectDir, "arsenal.lock.json");
}

export function emptyProjectLock(): ProjectLock {
  return { schemaVersion: 1, skills: {} };
}

export async function readProjectLock(projectDir: string): Promise<ProjectLock> {
  try {
    return await readJsonSchema(projectLockPath(projectDir), projectLockSchema);
  } catch (error: unknown) {
    if (error instanceof ArsenalError && error.code === "not_found") {
      return emptyProjectLock();
    }
    throw error;
  }
}

export async function writeProjectLock(projectDir: string, lock: ProjectLock): Promise<void> {
  await writeJsonAtomic(projectLockPath(projectDir), lock);
}

/**
 * Lock path that serializes mutations of one project. It lives outside the project so it is never
 * committed, and is keyed by the resolved project path.
 */
export function projectMutationLock(projectDir: string): string {
  const digest = createHash("sha256").update(path.resolve(projectDir)).digest("hex").slice(0, 16);
  return path.join(tmpdir(), "arsenal-locks", digest);
}
