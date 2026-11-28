# Workflow progress (incomplete / blocked)

> Residue for **this run** only. Architecture-wide incomplete goals live in root `progress.md`.
> Low/Question leftovers go to **Backlog** with `Expires:` (+30 days default). Drop or `wontfix` after expiry.

## Blocked

| Task id | Blocker | Since | Needed from |
|---------|---------|-------|-------------|
| T2 | npm publish returned 403. The account `beez_dolphins24` must approve with an authenticator code or a granular token that can bypass 2FA. | 2026-11-28 | user |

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

### B4 — Spurious AGENTS.md end marker before start
- Related findings: R4
- Status: deferred
- What's left: Search for `<!-- skill-arsenal:end -->` only after the start marker. A marker that appears before the start is a broken block, not a reason to append a second one.
- Why: Low
- Expires: 2026-12-28
- Updated: 2026-11-28

### B5 — Non-atomic AGENTS.md writes
- Related findings: R5
- Status: deferred
- What's left: Write `AGENTS.md` through a temp file and atomic rename, the same way the project lock is written.
- Why: Low
- Expires: 2026-12-28
- Updated: 2026-11-28

## Open questions

- [x] Silent discovery skips are install warnings (prior run, fixed).
