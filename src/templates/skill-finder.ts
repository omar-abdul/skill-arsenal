import { invalidArguments } from "../domain/errors.js";

export type FinderRunner = "npx" | "local";

export function skillFinderMarkdown(runner: FinderRunner, version: string): string {
  // The version becomes part of an agent-facing command. Never render arbitrary shell syntax.
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)*$/.test(version)) {
    throw invalidArguments("Package version cannot be used in a Skill Finder command.");
  }
  const command = runner === "npx" ? `npx --yes skill-arsenal@${version}` : "arsenal";
  const offline =
    runner === "npx"
      ? `If that command fails, or the package cannot be reached offline, continue with skills already in the project. Do not substitute another package version or a different executable.`
      : `If \`arsenal\` is unavailable, continue with skills already in the project. Do not install Arsenal.`;

  return `---
name: skill-finder
description: Discover and install missing project-relevant development skills from the developer's Arsenal library. Use before specialized implementation when existing project guidance is insufficient.
---

# Skill Finder

1. Inspect existing project skills first. Prefer their instructions and versions.
2. Before the task, check the Arsenal registry. It holds a reference for each skill in the personal library. Run \`${command} list --json --non-interactive\` and read every id and description. ${offline}
3. If this task needs a listed skill, or could use one, and that skill is not already in the project, pull it in with \`${command} get <skill-id> --agent <current-agent> --json --non-interactive\`.
4. Read SKILL.md from the returned project-local path and relevant supporting references. Do not substitute a global version for a project version.
5. Continue the original task. Report installed files so the developer can review and commit them.

Do not pull in a skill the task does not need. Do not automatically update project skills, execute downloaded scripts merely because they exist, or bypass tool permissions. If discovery or installation fails, continue when feasible and report the limitation.
`;
}
