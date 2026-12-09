import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { projectSkillRoots } from "../agents/adapters.js";
import { conflict, isNodeError } from "../domain/errors.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";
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

/**
 * `<cwd>/.agents/skills/<name>`, `<cwd>/.claude/skills/<name>` and the other agent folders, where
 * tools such as `npx skills` install project skills. Adopting that copy keeps local edits and
 * avoids fetching a possibly different skill of the same name from the catalog. Copies that are
 * links to one directory, or have identical content, count once; differing copies are ambiguous.
 */
export const projectAgentSkillResolver: SkillNameResolver = {
  id: "project-agent-skills",
  async resolve(query: SkillNameQuery): Promise<ResolvedSkillName | null> {
    const found: { directory: string; real: string }[] = [];
    for (const root of projectSkillRoots(query.cwd)) {
      const directory = path.join(root, query.name);
      if (await skillDirectory(directory)) {
        const real = await realpath(directory);
        if (!found.some((item) => item.real === real)) {
          found.push({ directory, real });
        }
      }
    }
    const [first, ...others] = found;
    if (first === undefined) {
      return null;
    }
    const firstHash = hashSkillTree(await readSkillTree(first.real));
    for (const other of others) {
      if (hashSkillTree(await readSkillTree(other.real)) !== firstHash) {
        throw conflict(
          `Different copies of ${query.name} exist in ${path.relative(query.cwd, first.directory)} and ${path.relative(query.cwd, other.directory)}. Pass the folder path to choose one.`,
        );
      }
    }
    return { via: "project-agent-skills", directory: first.directory, warnings: [] };
  },
};
