# Workflow progress (incomplete / blocked)

> Residue for **this run** only. Architecture-wide incomplete goals live in root `progress.md`.
> Low/Question leftovers go to **Backlog** with `Expires:` (+30 days default). Drop or `wontfix` after expiry.

## Blocked

| Task id | Blocker | Since | Needed from |
|---------|---------|-------|-------------|
| | | | |

## Incomplete after verify

| Task id | What’s left | Severity residue | Next step |
|---------|-------------|------------------|-----------|
| | | | |

## Backlog (deferred Low / Question)

> Not in-flight work. Do not copy these into root `progress.md`.

### B1 — Split the live skill test
- Related findings: R6
- Status: deferred
- What's left: Give each of `find-skills`, `hyperframes-cli`, and `agent-browser` its own test so one failure does not hide the others.
- Why: Low
- Expires: 2026-12-26
- Updated: 2026-11-26

### B2 — Check the cache index in the live test
- Related findings: R7
- Status: deferred
- What's left: Assert `cache/index.json` description matches the `SKILL.md` frontmatter after a live install.
- Why: Low
- Expires: 2026-12-26
- Updated: 2026-11-26

### B3 — Remote clone timeout override
- Related findings: R8
- Status: deferred
- What's left: `file:` clones time out at 60s and other remotes at 300s. A shorter remote default with an explicit override is still open.
- Why: Low
- Expires: 2026-12-26
- Updated: 2026-11-26

## Open questions

- [x] Silent discovery skips are install warnings (R9, fixed with R2).
