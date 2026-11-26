export const skillFinderMarkdown = `---
name: skill-finder
description: Discover and install missing project-relevant development skills from the developer's Arsenal library. Use before specialized implementation when existing project guidance is insufficient.
---

# Skill Finder

1. Inspect existing project skills first. Prefer their instructions and versions.
2. If relevant guidance is missing, check whether the arsenal executable is available.
3. If unavailable, continue normally with existing project guidance. Do not install Arsenal.
4. Run \`arsenal list --json --non-interactive\` or \`arsenal search "<task keywords>" --json --non-interactive\`. The description on each result is the description written in that skill's SKILL.md. Read those descriptions and decide which skills this task needs.
5. Select only clearly relevant missing skills. Explain the proposed additions and obtain approval according to the developer's policy.
6. Run \`arsenal get <skill-id> --agent <current-agent> --json --non-interactive\` with the appropriate approval flags if needed.
7. Read SKILL.md from the returned project-local path and relevant supporting references. Do not substitute a global version for a project version.
8. Continue the original task. Report installed files so the developer can review and commit them.

Do not install unrelated skills, automatically update project skills, execute downloaded scripts merely because they exist, or bypass tool permissions. If discovery or installation fails, continue when feasible and report the limitation.
`;
