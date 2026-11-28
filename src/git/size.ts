import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";

/** Estimate clone disk usage without following links. Stop once the byte budget is exceeded. */
export async function directoryExceedsBytes(root: string, maxBytes: number): Promise<boolean> {
  let total = 0;
  async function walk(directory: string): Promise<boolean> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error: unknown) {
      if (isNodeError(error, "ENOENT")) return false;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (await walk(file)) return true;
      } else {
        try {
          total += (await stat(file)).size;
        } catch (error: unknown) {
          if (!isNodeError(error, "ENOENT")) throw error;
        }
        if (total > maxBytes) return true;
      }
    }
    return false;
  }
  return walk(root);
}
