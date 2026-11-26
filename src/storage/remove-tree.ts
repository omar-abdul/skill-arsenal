import { lstat, rm } from "node:fs/promises";
import path from "node:path";
import { isNodeError, rejected } from "../domain/errors.js";
import { assertInsideRoot } from "../security/paths.js";

/** Delete a real skill directory inside an allowed root. Returns false when it is already gone. */
export async function removeSkillDirectory(root: string, destination: string): Promise<boolean> {
  const inside = assertInsideRoot(root, destination);
  if (path.resolve(inside) === path.resolve(root)) {
    throw rejected("Refusing to remove the skills root.");
  }
  let info;
  try {
    info = await lstat(inside);
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw rejected("Refusing to remove a skill path that is not a real directory.");
  }
  await rm(inside, { recursive: true });
  return true;
}
