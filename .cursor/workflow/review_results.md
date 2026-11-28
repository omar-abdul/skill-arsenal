# Review results — Shelf adoption

- Date: 2026-11-28
- Mode: verify
- Scope: `src/templates/agents-block.ts`, `src/application/agents-md.ts`, `src/application/init-project.ts`, `src/application/install-local.ts`, `src/library/discover.ts`, `src/library/skills-lock.ts`, `src/storage/skill-tree.ts`, `src/commands/register.ts`, `project.md`, `README.md`, `tests/integration/shelf-adoption.test.ts`, `tests/integration/local-journey.test.ts`
- Goal: GOAL.md — Shelf adoption: AGENTS.md, symlink import, provenance, npx docs

## Summary

| ID | Severity | Status | Path | Title |
|----|----------|--------|------|-------|
| R1 | Medium | fixed | `src/library/skills-lock.ts` | Present but invalid `commit` still yields `kind: "git"` |
| R2 | Medium | fixed | `src/application/init-project.ts` | `init` may persist Skill Finder before `AGENTS.md` sync fails |
| R3 | Medium | fixed | `tests/integration/shelf-adoption.test.ts` | Path-safety regressions untested |
| R4 | Low | deferred | `src/application/agents-md.ts` | Spurious end marker can append a second block |
| R5 | Low | deferred | `src/application/agents-md.ts` | Non-atomic `AGENTS.md` writes |

## Assessment overview

- Guidelines: README stays npx-first. `project.md` matches the marked-block contract. T3 said an unusable revision must keep `kind: "local"`.
- Blast radius: A failed `AGENTS.md` sync still leaves Skill Finder and `arsenal.lock.json` updated. A bad `commit` records Git provenance the task said to drop.
- Security: Escaping symlinks are rejected, credentialed Git URLs fall back to local, `skillPath` goes through `assertPortableRelative`, and a symlink `AGENTS.md` is refused. Those paths are only partly tested.
- Readability: Provenance mapping and the agents block are small and local.
- Extensibility: The lock parser is the single place that decides git versus local.
- Cohesiveness: Skill publish and the agents file are one `init` operation with two failure points.

## Critical

None.

## High

None.

## Medium

### R1 — Present but invalid `commit` still yields `kind: "git"`
- Severity: Medium
- Status: fixed
- Path: `src/library/skills-lock.ts`
- Area: guidelines
- Finding: T3 says an unusable revision keeps `kind: "local"`. `mapEntryToGitSource` omits a `commit` that fails `commitPattern` and still returns a git source.
- Evidence: `src/library/skills-lock.ts` sets `revision` only when `commitPattern` matches, then always returns `{ kind: "git", url, ... }` when the url was usable. A present but invalid `commit` is an unusable revision, not an absent one. An absent `commit` may still be git provenance.
- Suggested fix: When `commit` is present and does not match the hex pattern, return null so the install records `kind: "local"`. Add a regression test (see R3).

### R2 — `init` may persist Skill Finder before `AGENTS.md` sync fails
- Severity: Medium
- Status: fixed
- Path: `src/application/init-project.ts`
- Area: blast-radius
- Finding: Skill Finder directories and `arsenal.lock.json` are written before `syncProjectAgentsMd`. A conflict or rejection from `AGENTS.md` leaves the project half-initialized.
- Evidence: `init-project.ts` publishes finder files and calls `writeProjectLock` before `syncProjectAgentsMd`. An edited agents block throws `conflict` only inside that later call.
- Suggested fix: Resolve the agents-file outcome before publishing finder files or the project lock. On conflict or rejection, leave Skill Finder and the lock unchanged.

### R3 — Path-safety regressions untested
- Severity: Medium
- Status: fixed
- Path: `tests/integration/shelf-adoption.test.ts`
- Area: security
- Finding: The security behavior is implemented and untested for three cases the goal called out.
- Evidence: No test shows that `init` rejects a symlink `AGENTS.md` and leaves the project lock unchanged. No test shows `skillPath` containing `..` records `kind: "local"`. No test shows a present invalid `commit` records `kind: "local"`.
- Suggested fix: Add those three offline temp-directory cases. The symlink `AGENTS.md` case must also assert the project lock was not written with a new Skill Finder if R2's ordering fix holds.

## Low

### R4 — Spurious end marker can append a second block
- Severity: Low
- Status: deferred
- Path: `src/application/agents-md.ts`
- Area: cohesiveness
- Finding: `endIdx` is the first `<!-- skill-arsenal:end -->` in the file, even when it appears before the start marker. The condition `endIdx < startIdx` then appends a second block instead of treating the markers as broken.
- Evidence: `agents-md.ts` uses `content.indexOf(agentsBlockEndMarker)` without requiring the end marker to follow the start marker that was found.
- Suggested fix: Search for the end marker only after `startIdx`. Not required for this close unless the orchestrator asks.

### R5 — Non-atomic `AGENTS.md` writes
- Severity: Low
- Status: deferred
- Path: `src/application/agents-md.ts`
- Area: blast-radius
- Finding: `AGENTS.md` is written with `writeFile`. Other project and library writes use a temp file and replace.
- Evidence: `syncProjectAgentsMd` calls `writeFile` for create, append, and replace.
- Suggested fix: Write the next contents to a temp file in the project and rename it over `AGENTS.md`. Not required for this close unless the orchestrator asks.

## Verify pass notes

| Finding id | Prior status | Verify result | Notes |
|------------|--------------|---------------|-------|
| R1 | fixed | fixed | Invalid non-empty `commit` returns null. Regression test present. Orchestrator `pnpm check` exit 0 on 2026-11-28. |
| R2 | fixed | fixed | `AGENTS.md` sync runs before Skill Finder and the project lock. Symlink `AGENTS.md` test asserts no partial init. |
| R3 | fixed | fixed | Tests cover symlink `AGENTS.md`, `skillPath` with `..`, and an invalid commit. |
| R4 | open | deferred | Low. Moved to workflow progress Backlog B4. Expires 2026-12-28. |
| R5 | open | deferred | Low. Moved to workflow progress Backlog B5. Expires 2026-12-28. |
