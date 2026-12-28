import { z } from "zod";
import { network, rejected } from "../domain/errors.js";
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
    const exact = parsed.data.skills
      .filter(
        (skill) => skill.name.toLowerCase() === needle || skill.skillId.toLowerCase() === needle,
      )
      .sort((left, right) => (right.installs ?? 0) - (left.installs ?? 0));
    if (exact.length === 0) {
      return null;
    }
    const match = exact.find((skill) => githubSkillUrl(skill.source) !== null);
    if (match === undefined) {
      throw rejected(
        `The Vercel skills catalog lists ${query.name}, but not from a GitHub owner/repo Arsenal can clone.`,
      );
    }
    const url = githubSkillUrl(match.source);
    if (url === null) {
      return null;
    }
    const skillId = assertSkillId(match.skillId);
    const warnings: string[] = [];
    if (exact.length > 1) {
      warnings.push(
        `Using ${match.source} (${skillId}), the most-installed Vercel skills match. ${exact.length - 1} other catalog entries share this name.`,
      );
    }
    return { via: "vercel-skills", git: { url, skillId }, warnings };
  },
};
