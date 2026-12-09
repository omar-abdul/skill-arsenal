import { npxRunnerCommand } from "./skill-finder.js";

export const agentsBlockStartMarker = "<!-- skill-arsenal:start -->";
export const agentsBlockEndMarker = "<!-- skill-arsenal:end -->";

export function agentsBlockText(): string {
  return `${agentsBlockStartMarker}
## Skill Arsenal

Before you start the task, check the Arsenal registry. It holds a reference for each skill in the personal library: an id and the description written in that skill.

Run \`${npxRunnerCommand} list --json --non-interactive\` and read every description. If this task needs a listed skill, or could use one, and that skill is not already in the project, pull it in with \`${npxRunnerCommand} get <id> --json --non-interactive\`. Then read the project copy of its SKILL.md and follow it.

If the list is empty, the command fails, or no listed skill applies, continue with the skills already in this project. Do not pull in a skill the task does not need.
${agentsBlockEndMarker}`;
}
