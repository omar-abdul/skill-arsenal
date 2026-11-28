# Workflow CHANGELOG

> Fixer appends one entry per correction pass. Do not use this as the product changelog.

## 2026-11-28 — Shelf adoption — correct pass

### Fixed

- **R1** — Invalid non-empty `commit` in skills-lock now maps to local provenance (`src/library/skills-lock.ts`)
- **R2** — `init` syncs `AGENTS.md` before Skill Finder publish and `arsenal.lock.json` write (`src/application/init-project.ts`)
- **R3** — Regression tests for symlink `AGENTS.md`, `skillPath` with `..`, and invalid commit (`tests/integration/shelf-adoption.test.ts`)

### Notes

- Tasks touched: T2, T3 (review alignment)
- Tests / checks run: `pnpm test` (exit 0), `pnpm check` (exit 0)
- Deferred: R4, R5 (Low; out of scope for this pass)

## 2026-11-26 — Live skill tests and review — correct pass

### Fixed

- **R1** — Gated `live-skills.test.ts` on `ARSENAL_LIVE_TESTS=1`; added `pnpm test:live` via `vitest.live.config.ts` (`package.json`, `tests/integration/live-skills.test.ts`)
- **R2** — `discoverLocalSkills` returns skip warnings; install-local/git merge them into install `warnings` (`src/library/discover.ts`, `src/application/install-*.ts`)
- **R3** — Offline fixture test for multi-skill, duplicate id, and invalid sibling cases (`tests/integration/discover-install.test.ts`)
- **R4** — Live test asserts 40-hex `revision` and optional `path`/`ref` on git lock sources (`tests/integration/live-skills.test.ts`)
- **R5** — Live test compares full skill tree bytes between global library and project copy (`tests/integration/live-skills.test.ts`)
- **R9** — Resolved with R2 visible skip warnings on install

### Notes

- Tasks touched: (orchestrator-owned)
- Tests / checks run: `pnpm test` (exit 0, offline); `pnpm typecheck`; eslint on touched files; `pnpm test:live` failed on `hyperframes-cli` git timeout (network), not re-run as pass
- **R8 follow-up** — Remote git clone timeout raised to 300s; `file:` clones stay at 60s (`src/git/clone.ts`)
- **Verify** — Corrector `pnpm test:live` exit 0 (~400s). Orchestrator `pnpm test` exit 0 (31 passed, 1 skipped) and `pnpm typecheck` exit 0 on 2026-11-26.
