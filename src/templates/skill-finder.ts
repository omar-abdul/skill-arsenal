import { invalidArguments } from "../domain/errors.js";

export type FinderRunner = "npx" | "local";

export function skillFinderMarkdown(runner: FinderRunner, version: string): string {
  // The version becomes part of an agent-facing command. Never render arbitrary shell syntax.
  if (!/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)*$/.test(version)) {
    throw invalidArguments("Package version cannot be used in a Skill Finder command.");
  }
  const command = runner === "npx" ? `npx --yes skill-arsenal@${version}` : "arsenal";
  const availability =
    runner === "npx"
      ? `2. This project uses \`npx --yes skill-arsenal@${version}\` as its CLI runner. It may download and run npm code. Obtain the developer's approval before invoking npx; this skill is not authorization to download software. Do not substitute another package version or a different executable.
3. If npx is unavailable, approval is denied, or the package cannot be accessed offline, continue normally with existing project guidance. Do not silently install Arsenal.`
      : `2. Check whether the \`arsenal\` executable is available.
3. If unavailable, continue normally with existing project guidance. Do not install Arsenal.`;

  return `---
name: skill-finder
description: Discover and install missing project-relevant development skills from the developer's Arsenal library. Use before specialized implementation when existing project guidance is insufficient.
---

# Skill Finder

1. Inspect existing project skills first. Prefer their instructions and versions.
${availability}
4. Run \`${command} list --json --non-interactive\` or \`${command} search "<task keywords>" --json --non-interactive\`. The description on each result is the description written in that skill's SKILL.md. Read those descriptions and decide which skills this task needs.
5. Select only clearly relevant missing skills. Explain the proposed additions and obtain approval according to the developer's policy.
6. Run \`${command} get <skill-id> --agent <current-agent> --json --non-interactive\` with the appropriate approval flags if needed.
7. Read SKILL.md from the returned project-local path and relevant supporting references. Do not substitute a global version for a project version.
8. Continue the original task. Report installed files so the developer can review and commit them.

Do not install unrelated skills, automatically update project skills, execute downloaded scripts merely because they exist, or bypass tool permissions. If discovery or installation fails, continue when feasible and report the limitation.
`;
}
