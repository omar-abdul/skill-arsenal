# GOAL — Publish 0.1.0 and probe Skill Finder

- **Architecture id:** n/a
- **Mode:** A-light
- **Why:** Release smoke and an invocation check. No auth, ownership, or schema change.
- **Started:** 2026-11-28
- **Owner run:** skill-arsenal publish probe

## Summary

Build the package, inspect `npm pack --dry-run`, and publish `skill-arsenal@0.1.0`. In a new directory, use the published CLI to install one skills.sh skill into the personal library and run `init`. A second agent, with no mention of Arsenal or the skill name, gets a normal task in that project. Record whether it searches the library and copies the skill.

## Scope in

- `pnpm build`, then `npm pack --dry-run`.
- `npm publish` of the current 0.1.0 package after the dry-run is clean.
- One temporary project outside this repository.
- One skills.sh skill installed with the published CLI into `ARSENAL_HOME` for that probe, defaulting to the user library only if a dedicated home is not set. This probe uses a dedicated `ARSENAL_HOME` under the temp project so the developer library is not modified.
- `init` in that project.
- A clean-context agent prompted with a task that matches the installed skill, without naming Arsenal or the skill.

## Scope out

- Git commit or push.
- `arsenal push` of any library.
- Changes to product source unless publish is blocked by a package defect.
- Live-test backlog items B1–B5.

## Verification (from architecture or user)

- [x] `npm pack --dry-run` lists `dist/cli.js`, `README.md`, `LICENSE`, and `package.json`, and does not list tests, `.cursor`, or env files.
- [x] `skill-arsenal@0.1.0` is on the npm registry.
- [x] The temp project contains `AGENTS.md` with the skill-arsenal markers and `.agents/skills/skill-finder/SKILL.md`.
- [x] The clean-context agent was not told the skill name or to run Arsenal. The report says whether it ran `skill-arsenal search` or `get`.

Closed 2026-11-28. `npm view skill-arsenal version` printed `0.1.0`. The probe agent ran `search` and `get`. `pnpm check` exit 0 (85 passed, 1 skipped).

## Notes

No root `architecture.md`. The package was unpublished at the start of this run. npm credentials stay in the user npm login; do not print tokens.
