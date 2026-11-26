# GOAL — Live skill tests and review

- **Architecture id:** n/a
- **Mode:** A
- **Why:** The user asked to review the skill-install work and the tests, not only to get a green suite.
- **Started:** 2026-11-26
- **Owner run:** skill-arsenal live skills

## Summary

Comprehensive tests must show that bare skill names and the named GitHub repositories install into the personal library, that `registry.json` copies each description from `SKILL.md`, and that `get` places the skill in `.agents/skills`. A reviewer then checks that work and those tests.

## Scope in

- Tests for `find-skills` (`vercel-labs/skills`), `hyperframes-cli` (`heygen-com/hyperframes`), and `agent-browser` (`vercel-labs/agent-browser`).
- Registry description equality, list JSON, and project copy under `.agents/skills`.
- Review of the skill acquisition, catalog, and new tests.

## Scope out

- `arsenal push` / `pull`, `source add`, and publishing the library.
- Using the developer’s real `~/.arsenal` or credentials.
- Git commit or push.

## Verification (from architecture or user)

- [x] Bare `arsenal install <name>` installs each of the three skills into a temporary library.
- [x] `library/registry.json` name and description match that skill’s `SKILL.md` frontmatter, with source path `skills/<id>`.
- [x] `arsenal list --json` returns that same description.
- [x] `arsenal get <id>` writes `.agents/skills/<id>/SKILL.md` and does not touch the global copy afterward.
- [x] `pnpm test` passes offline. `pnpm test:live` installs the three skills.
- [x] Reviewer findings for Critical, High, and in-scope Medium are closed or explicitly deferred.

## Notes

No root `architecture.md`. Do not invent a G-id. Tests must set `ARSENAL_HOME` to a temp directory. Live GitHub and skills.sh calls need network. Raise Vitest timeouts above the default 5s.
