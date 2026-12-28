import { z } from "zod";
import { conflict, network, rejected } from "../domain/errors.js";
import { assertSkillId } from "../domain/skill-id.js";
import type { ResolvedSkillName, SkillNameQuery, SkillNameResolver } from "./types.js";

const searchResponseSchema = z.object({
  skills: z.array(
    z.object({
      source: z.string(),
      skillId: z.string(),
      name: z.string(),
      installs: z.number().optional(),
    }),
  ),
});

const maxListedCandidates = 10;

const githubSourcePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

function catalogBase(env: NodeJS.ProcessEnv): string {
  const configured = env["SKILLS_API_URL"] ?? "https://skills.sh";
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw rejected("SKILLS_API_URL is not a valid URL.");
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw rejected("SKILLS_API_URL must use https, or http on localhost.");
  }
  return configured.replace(/\/$/, "");
}

function githubSkillUrl(source: string): string | null {
  if (!githubSourcePattern.test(source) || source.includes("..")) {
    return null;
  }
  return `https://github.com/${source}`;
}

/** Exact skill name from the Vercel skills catalog at skills.sh. */
export const vercelSkillsResolver: SkillNameResolver = {
  id: "vercel-skills",
  async resolve(query: SkillNameQuery): Promise<ResolvedSkillName | null> {
    const endpoint = new URL("/api/search", `${catalogBase(query.env)}/`);
    endpoint.searchParams.set("q", query.name);
    // Local resolvers already ran, so a failure here means the name could not be checked at all.
    // Report it as a network failure rather than as a skill that does not exist.
    let response: Response;
    try {
      response = await query.fetch(endpoint, { signal: AbortSignal.timeout(10_000) });
    } catch {
      throw network(
        `Could not reach the skills catalog at ${endpoint.origin} to look up ${query.name}. Install from a Git URL or local folder, or retry when online.`,
      );
    }
    if (!response.ok) {
      throw network(
        `The skills catalog at ${endpoint.origin} answered HTTP ${response.status} for ${query.name}.`,
      );
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw rejected(`The skills catalog at ${endpoint.origin} returned invalid JSON.`);
    }
    const parsed = searchResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw rejected(`The skills catalog at ${endpoint.origin} returned an unexpected response.`);
    }
    const needle = query.name.toLowerCase();
    // The same skill can be listed more than once; only distinct repository + id pairs compete.
    const candidates = new Map<string, (typeof parsed.data.skills)[number]>();
    for (const skill of parsed.data.skills) {
      if (skill.name.toLowerCase() !== needle && skill.skillId.toLowerCase() !== needle) {
        continue;
      }
      const key = `${skill.source.toLowerCase()}\n${skill.skillId.toLowerCase()}`;
      const previous = candidates.get(key);
      if (previous === undefined || (skill.installs ?? 0) > (previous.installs ?? 0)) {
        candidates.set(key, skill);
      }
    }
    if (candidates.size === 0) {
      return null;
    }
    // Several publishers can use one name. Popularity is not provenance, so refuse to choose.
    if (candidates.size > 1) {
      const listed = [...candidates.values()]
        .sort((left, right) => (right.installs ?? 0) - (left.installs ?? 0))
        .slice(0, maxListedCandidates)
        .map((skill) => {
          const url = githubSkillUrl(skill.source);
          return url === null
            ? `  ${skill.source} (${skill.skillId})`
            : `  arsenal install ${url} --skill ${skill.skillId}`;
        });
      const more =
        candidates.size > maxListedCandidates
          ? `\n  …and ${candidates.size - maxListedCandidates} more`
          : "";
      throw conflict(
        `The skills catalog lists ${candidates.size} different skills named ${query.name}. Choose one by its repository:\n${listed.join("\n")}${more}`,
      );
    }
    const [match] = [...candidates.values()];
    const url = match === undefined ? null : githubSkillUrl(match.source);
    if (match === undefined || url === null) {
      throw rejected(
        `The skills catalog lists ${query.name}, but not from a GitHub owner/repo Arsenal can clone.`,
      );
    }
    return {
      via: "vercel-skills",
      git: { url, skillId: assertSkillId(match.skillId) },
      warnings: [],
    };
  },
};
