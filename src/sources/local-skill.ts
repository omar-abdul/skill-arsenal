import { lstat } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";
import type { ResolvedSkillName, SkillNameQuery, SkillNameResolver } from "./types.js";

async function skillDirectory(directory: string): Promise<boolean> {
  try {
    const info = await lstat(path.join(directory, "SKILL.md"));
    return info.isFile() && !info.isSymbolicLink();
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

function directoryResolver(
  id: ResolvedSkillName["via"],
  locate: (query: SkillNameQuery) => string,
): SkillNameResolver {
  return {
    id,
    async resolve(query: SkillNameQuery): Promise<ResolvedSkillName | null> {
      const directory = locate(query);
      if (!(await skillDirectory(directory))) {
        return null;
      }
      return { via: id, directory, warnings: [] };
    },
  };
}

/** `<cwd>/skills/<name>` */
export const localSkillsDirectoryResolver: SkillNameResolver = directoryResolver(
  "local-skills",
  (query) => path.join(query.cwd, "skills", query.name),
);

/** `<cwd>/<name>` when that folder is itself a skill. */
export const cwdSkillDirectoryResolver: SkillNameResolver = directoryResolver(
  "local-directory",
  (query) => path.join(query.cwd, query.name),
);
