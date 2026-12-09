import { notFound } from "../domain/errors.js";
import {
  cwdSkillDirectoryResolver,
  localSkillsDirectoryResolver,
  projectAgentSkillResolver,
} from "./local-skill.js";
import type { ResolvedSkillName, SkillNameQuery, SkillNameResolver } from "./types.js";
import { vercelSkillsResolver } from "./vercel-skills.js";

/**
 * A skill already on disk is used immediately. The Vercel catalog is only
 * contacted when the name is not already a local skill.
 */
export const defaultSkillNameResolvers: readonly SkillNameResolver[] = [
  localSkillsDirectoryResolver,
  cwdSkillDirectoryResolver,
  projectAgentSkillResolver,
  vercelSkillsResolver,
];

export function isBareSkillName(source: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(source) && !source.includes("..");
}

export async function resolveBareSkillName(
  name: string,
  query: Omit<SkillNameQuery, "name">,
  resolvers: readonly SkillNameResolver[] = defaultSkillNameResolvers,
): Promise<ResolvedSkillName> {
  for (const resolver of resolvers) {
    const resolved = await resolver.resolve({ ...query, name });
    if (resolved !== null) {
      return resolved;
    }
  }
  throw notFound(
    `No skill named ${name} in ./skills/${name}, ./${name}, the project's agent skill folders, or the Vercel skills catalog.`,
  );
}
