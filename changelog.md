# Changelog

## 2026-11-28 — Shelf adoption

`init` creates or appends a marked block in the project's `AGENTS.md` and leaves the rest of the file alone. `install` follows a symlinked skill directory, copies the file bytes, and records Git provenance when a matching `skills-lock.json` or `.skill-lock.json` entry is usable. An invalid commit, a path that escapes, or a missing lock stays a local copy. The README leads with `npx --yes skill-arsenal`.

Verified with `pnpm check` (exit 0: 85 passed, 1 skipped). No live agent session was run.
