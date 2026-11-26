# Review results — Live skill tests and review

- Date: 2026-11-26
- Mode: verify
- Scope: `tests/integration/live-skills.test.ts`, `src/library/discover.ts`, `src/git/clone.ts`, skill acquisition path, related `tests/`
- Goal: GOAL.md — Live skill tests and review

## Summary

| ID | Severity | Status | Path | Title |
|----|----------|--------|------|-------|
| R1 | High | fixed | `tests/integration/live-skills.test.ts` | Default `pnpm test` unconditionally depends on live network |
| R2 | Medium | fixed | `src/library/discover.ts` | Invalid sibling SKILL.md skipped with no warning |
| R3 | Medium | fixed | `tests/` | No fixture tests for discover.ts behavior changes |
| R4 | Medium | fixed | `tests/integration/live-skills.test.ts` | Weak git provenance assertions vs `git-install.test.ts` |
| R5 | Medium | fixed | `tests/integration/live-skills.test.ts` | `get` asserts SKILL.md only, not full skill tree |
| R6 | Low | deferred | `tests/integration/live-skills.test.ts` | One monolithic 900s test harms failure isolation |
| R7 | Low | deferred | `tests/integration/live-skills.test.ts` | Does not assert `cache/index.json` description parity |
| R8 | Low | deferred | `src/git/clone.ts` | 180s clone timeout applies to every git install |
| R9 | Question | fixed | `src/library/discover.ts` | Silent skip vs scan-time warnings — product intent? |

## Assessment overview

- Guidelines: Live network on default `pnpm test` conflicts with AGENTS.md §9 offline and fixture expectations.
- Blast radius: A silent discover skip affects every multi-skill install. The 180s timeout applies to every git clone.
- Security: No new auth, path, or credential regressions in scope.
- Readability: Live helpers are clear. The invalid-file skip is implicit.
- Extensibility: The new discovery rules have no fast regression tests.
- Cohesiveness: Library scan warns when it skips a skill. Discovery does not.

## Critical

None.

## High

### R1 — Default `pnpm test` unconditionally depends on live network
- Severity: High
- Status: fixed
- Path: `tests/integration/live-skills.test.ts`, `package.json`, `vitest.config.ts`
- Area: guidelines
- Finding: Every `pnpm test` clones three GitHub repositories and calls skills.sh. That takes many minutes and fails offline. AGENTS.md says integration tests use local fixtures and must not use the developer’s real home library or remote as the default path.
- Evidence: `vitest.config.ts` includes `tests/**/*.test.ts`. `live-skills.test.ts` has no env guard and a 900s timeout.
- Suggested fix: Skip the live file unless `ARSENAL_LIVE_TESTS=1`. Add `pnpm test:live` that sets that variable and runs the live file. Default `pnpm test` and `pnpm check` stay offline.

## Medium

### R2 — Invalid sibling SKILL.md skipped with no warning
- Severity: Medium
- Status: fixed
- Path: `src/library/discover.ts`, `src/application/install-local.ts`, `src/application/install-git.ts`
- Area: cohesiveness
- Finding: `discoverLocalSkills` swallows `rejected` errors while walking a repository. A monorepo can hide a broken skill. `scanSkillDirectory` records a warning for the same kind of failure.
- Evidence: `discover.ts` lines 70–76 catch `rejected` and continue with no message. Callers in `install-local.ts` and `install-git.ts` only receive the skill list.
- Suggested fix: Return the skipped paths and reasons from discovery and attach them to the install result warnings (stderr in human mode, `warnings` in JSON). Still install the selected valid skill.

### R3 — No fixture tests for discover.ts behavior changes
- Severity: Medium
- Status: fixed
- Path: `tests/`
- Area: guidelines
- Finding: Duplicate ids, an invalid sibling `SKILL.md`, and `--skill` selection are only covered by the slow live test.
- Evidence: No unit or local-fixture test calls `discoverLocalSkills` or `selectDiscoveredSkill` for those cases.
- Suggested fix: Add a temp-directory test with no network. Cover a multi-skill tree that requires `--skill`, a duplicate id that is rejected, and an invalid sibling `SKILL.md` that is skipped while the valid skill remains selectable. Assert the warning text from R2.

### R4 — Weak git provenance assertions
- Severity: Medium
- Status: fixed
- Path: `tests/integration/live-skills.test.ts`
- Area: guidelines
- Finding: The live lockfile check only asserts `kind` and `url`. `tests/integration/git-install.test.ts` also checks `path`, `ref`, and `revision`.
- Evidence: `live-skills.test.ts` `toMatchObject({ kind: "git", url: repoUrl })`.
- Suggested fix: When the live test runs, assert `revision` is a 40-character hex commit, `ref` is present when the install used a branch, and `path` is set when the skill is not the repository root. Do not require `path` when the skill is the repo root.

### R5 — `get` asserts SKILL.md only
- Severity: Medium
- Status: fixed
- Path: `tests/integration/live-skills.test.ts`
- Area: guidelines
- Finding: `get` is specified to copy the whole skill directory. The live test compares only `SKILL.md`.
- Evidence: `live-skills.test.ts` reads `project/.agents/skills/<id>/SKILL.md` and does not compare other files.
- Suggested fix: Compare the relative file list and bytes of the global skill directory with the project copy, skipping nothing the product would copy. The global `SKILL.md` hash must still be unchanged after `get`.

## Low

### R6 — One monolithic 900s test harms failure isolation
- Severity: Low
- Status: open
- Path: `tests/integration/live-skills.test.ts`
- Area: readability
- Finding: One `it` installs every skill, so the first failure hides the rest.
- Evidence: A single test callback loops `LIVE_SKILLS`.
- Suggested fix: Not required this run. Split per skill only if already touching the file for R4 or R5 and the split is small.

### R7 — Does not assert `cache/index.json` description parity
- Severity: Low
- Status: open
- Path: `tests/integration/live-skills.test.ts`
- Area: guidelines
- Finding: The disposable index is not checked against the SKILL.md description.
- Evidence: The test reads `registry.json` and list JSON only.
- Suggested fix: Not required this run.

### R8 — 180s clone timeout applies to every git install
- Severity: Low
- Status: open
- Path: `src/git/clone.ts`
- Area: blast-radius
- Finding: `cloneTimeoutMs` is 180000 for every shallow clone, including small local `file:` repos.
- Evidence: `src/git/clone.ts` constant `cloneTimeoutMs`.
- Suggested fix: Not required this run. A shorter default with a longer override can wait.

## Question

### R9 — Silent skip vs scan-time warnings — product intent?
- Severity: Question
- Status: fixed
- Path: `src/library/discover.ts`
- Area: cohesiveness
- Finding: Is a silent skip during acquisition intentional, or should it match scan warnings?
- Evidence: Same as R2.
- Suggested fix: Resolved by R2. Close this as fixed when warnings are returned.

## Verify pass notes

> Fill on verify pass only.

| Finding id | Prior status | Verify result | Notes |
|------------|--------------|---------------|-------|
| R1 | fixed | fixed | Live file skipped unless `ARSENAL_LIVE_TESTS=1`. Orchestrator `pnpm test`: 31 passed, 1 skipped. |
| R2 | fixed | fixed | Invalid sibling skills produce install warnings. |
| R3 | fixed | fixed | Offline `discover-install.test.ts`. |
| R4 | fixed | fixed | Live lockfile checks revision and optional path. |
| R5 | fixed | fixed | Live `get` compares the whole skill tree. |
| R6 | open | deferred | Backlog. Expires 2026-12-26. |
| R7 | open | deferred | Backlog. Expires 2026-12-26. |
| R8 | open | deferred | `file:` clones are 60s and remotes 300s. Further tuning is backlog. Expires 2026-12-26. |
| R9 | fixed | fixed | Closed with R2. |
