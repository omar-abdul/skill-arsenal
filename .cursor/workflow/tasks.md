# Tasks

> Orchestrator owns status transitions after evidence.
> Status: `pending` | `started` | `blocked` | `completed` | `skipped` | `cancelled`

## Task list

### T1 — Live and registry coverage for the three skills

| Field | Value |
|-------|-------|
| **id** | T1 |
| **status** | completed |
| **depends_on** | — |
| **Done when** | A Vitest integration file installs `find-skills`, `hyperframes-cli`, and `agent-browser` from the network into a temp `ARSENAL_HOME`, asserts `registry.json` descriptions match each `SKILL.md` frontmatter exactly and `source.path` is `skills/<id>`, asserts `list --json` returns that description, asserts `get` writes `.agents/skills/<id>/SKILL.md`, and `pnpm test` exits 0. |

**Description:** Add tests that exercise the real skills.sh name and the GitHub repositories `vercel-labs/skills`, `heygen-com/hyperframes`, and `vercel-labs/agent-browser`. Keep existing local and git fixtures. Do not point tests at the developer home library.

**Evidence:** `pnpm test` exit 0 on 2026-11-26 (31 passed, 1 skipped). `pnpm typecheck` exit 0. `pnpm test:live` exit 0 after the remote clone limit became 300s (~400s, reported by the Corrector). Live file is `tests/integration/live-skills.test.ts`, gated by `ARSENAL_LIVE_TESTS=1`.

---

## Legend

| Status | Meaning |
|--------|---------|
| pending | Defined, not started |
| started | In progress |
| blocked | See `.cursor/workflow/progress.md` |
| completed | Done when met; Verifier agrees (or no Critical residue) |
| skipped / cancelled | Requires user acknowledgment |
