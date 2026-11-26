import { notFound } from "../domain/errors.js";
import { cwdSkillDirectoryResolver, localSkillsDirectoryResolver } from "./local-skill.js";
import type { ResolvedSkillName, SkillNameQuery, SkillNameResolver } from "./types.js";
import { vercelSkillsResolver } from "./vercel-skills.js";

/** Catalog first, then a local skills directory, then a skill folder in the current directory. */
export const defaultSkillNameResolvers: readonly SkillNameResolver[] = [
  vercelSkillsResolver,
  localSkillsDirectoryResolver,
  cwdSkillDirectoryResolver,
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
    `No skill named ${name} in the Vercel skills catalog, ./skills/${name}, or ./${name}.`,
  );
}
