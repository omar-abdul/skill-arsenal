export type RankedSkill = {
  id: string;
  name: string;
  description: string;
  tags: readonly string[];
};

export type RankedHit = {
  id: string;
  description: string;
  score: number;
};

function normalize(value: string): string {
  return value.toLocaleLowerCase("en-US").replace(/\s+/g, " ").trim();
}

function tokensOf(value: string): string[] {
  const normalized = normalize(value);
  if (normalized.length === 0) {
    return [];
  }
  return normalized.split(" ");
}

/**
 * Exact id or name outranks tag matches, which outrank description token matches.
 * Equal scores are ordered by id.
 */
export function rankSkills(skills: readonly RankedSkill[], query: string, limit = 20): RankedHit[] {
  const queryTokens = tokensOf(query);
  if (queryTokens.length === 0) {
    return [];
  }
  const queryText = queryTokens.join(" ");
  const hits: RankedHit[] = [];

  for (const skill of skills) {
    const id = normalize(skill.id);
    const name = normalize(skill.name);
    const descriptionTokens = new Set(tokensOf(skill.description));
    const tags = new Set(skill.tags.map((tag) => normalize(tag)));
    let score = 0;
    if (queryText === id || queryText === name) {
      score = 1000;
    } else {
      for (const token of queryTokens) {
        if (id === token || name === token) {
          score += 800;
        } else if (tags.has(token)) {
          score += 50;
        } else if (descriptionTokens.has(token)) {
          score += 10;
        }
      }
    }
    if (score > 0) {
      hits.push({ id: skill.id, description: skill.description, score });
    }
  }

  hits.sort((left, right) => right.score - left.score || (left.id < right.id ? -1 : 1));
  return hits.slice(0, limit);
}
