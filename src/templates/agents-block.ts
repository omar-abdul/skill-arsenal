import { invalidArguments } from "../domain/errors.js";

export const agentsBlockStartMarker = "<!-- skill-arsenal:start -->";
export const agentsBlockEndMarker = "<!-- skill-arsenal:end -->";

export function agentsBlockText(version: string): string {
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)*$/.test(version)) {
    throw invalidArguments("Package version cannot be used in the Arsenal AGENTS.md block.");
  }
  return `${agentsBlockStartMarker}
## Skill Arsenal

Before you start the task, check the Arsenal registry. It holds a reference for each skill in the personal library: an id and the description written in that skill.

Run \`npx --yes skill-arsenal@${version} list --json --non-interactive\` and read every description. If this task needs a listed skill, or could use one, and that skill is not already in the project, pull it in with \`npx --yes skill-arsenal@${version} get <id> --json --non-interactive\`. Then read the project copy of its SKILL.md and follow it.

If the list is empty, the command fails, or no listed skill applies, continue with the skills already in this project. Do not pull in a skill the task does not need.
${agentsBlockEndMarker}`;
}
