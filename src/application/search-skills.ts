import { invalidArguments } from "../domain/errors.js";
import { rankSkills } from "../search/rank.js";
import { listGlobalSkills, type ListedSkill } from "./list-skills.js";

export type SearchHit = ListedSkill & {
  score: number;
};

export async function searchGlobalSkills(input: {
  home: string;
  projectDir: string;
  query: string;
}): Promise<{ skills: SearchHit[]; warnings: string[] }> {
  if (input.query.trim().length === 0) {
    throw invalidArguments("Search query must not be empty.");
  }
  const listed = await listGlobalSkills({ home: input.home, projectDir: input.projectDir });
  const ranked = rankSkills(
    listed.skills.map((skill) => ({
      id: skill.id,
      name: skill.id,
      description: skill.description,
      tags: skill.tags,
    })),
    input.query,
  );
  const byId = new Map(listed.skills.map((skill) => [skill.id, skill]));
  const skills: SearchHit[] = [];
  for (const hit of ranked) {
    const skill = byId.get(hit.id);
    if (skill === undefined) {
      continue;
    }
    skills.push({ ...skill, score: hit.score });
  }
  return { skills, warnings: listed.warnings };
}
