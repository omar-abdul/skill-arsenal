import { npxRunnerCommand, type FinderRunner } from "./skill-finder.js";

export const agentsBlockStartMarker = "<!-- skill-arsenal:start -->";
export const agentsBlockEndMarker = "<!-- skill-arsenal:end -->";

/** Uses the same runner as Skill Finder, so `init --runner local` never tells agents to run npx. */
export function agentsBlockText(runner: FinderRunner): string {
  const command = runner === "npx" ? npxRunnerCommand : "arsenal";
  const unavailable =
    runner === "npx" ? "the command fails" : "`arsenal` is unavailable or the command fails";
  return `${agentsBlockStartMarker}
## Skill Arsenal

Before you start the task, check the Arsenal registry. It holds a reference for each skill in the personal library: an id and the description written in that skill.

Run \`${command} list --json --non-interactive\` and read every description. If this task needs a listed skill, or could use one, and that skill is not already in the project, pull it in with \`${command} get <id> --json --non-interactive\`. Then read the project copy of its SKILL.md and follow it.

If the list is empty, ${unavailable}, or no listed skill applies, continue with the skills already in this project. Do not pull in a skill the task does not need.${runner === "local" ? " Do not install Arsenal." : ""}
${agentsBlockEndMarker}`;
}
