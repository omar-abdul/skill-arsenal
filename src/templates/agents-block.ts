import { invalidArguments } from "../domain/errors.js";

export const agentsBlockStartMarker = "<!-- skill-arsenal:start -->";
export const agentsBlockEndMarker = "<!-- skill-arsenal:end -->";

export function agentsBlockText(version: string): string {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)*$/.test(version)) {
    throw invalidArguments("Package version cannot be used in the Arsenal AGENTS.md block.");
  }
  return `${agentsBlockStartMarker}
## Skill Arsenal

Before specialized implementation, read the project Skill Finder skill at \`.agents/skills/skill-finder/SKILL.md\` (or the copy for your agent) and follow it.

Run \`npx --yes skill-arsenal@${version}\` when Arsenal is needed. Install a global skill into this project only when it is clearly relevant and only after the developer approves. If npx is unavailable or fails, continue with skills already in this repository.
${agentsBlockEndMarker}`;
}
