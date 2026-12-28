# Changelog

## 2026-12-28 — Catalog names are never guessed; clearer Skill Finder

`install <name>` no longer picks the most-installed skills.sh entry when different repositories publish a skill with that name: it exits 4 (`conflict`) and lists an `arsenal install <url> --skill <id>` command for each, as `project.md` requires. A name published by one repository still installs directly. Skill Finder now names the valid `--agent` ids (`claude-code`, `codex`, `cursor`, `pi`, `agents`), and Finder and the `AGENTS.md` block ask the agent to pull in only skills the task needs, dropping "or could use one". Projects initialized earlier keep their text, which keeps working; `init` now reports it as a conflict whose message says an earlier release may have written it, and `init --replace` adopts the new text. The README no longer promises that releases never change the Finder text, and `project.md` §8 records this decision.

## 2026-12-28 — Review fixes: safer update, cross-volume copies, JSON usage errors

`update <id>` no longer overwrites a project skill that `arsenal.lock.json` does not record: like a locally edited copy it is a conflict (exit 4) when named, and left in place with a warning otherwise; `--replace` still overwrites. `update` and `get --replace` now work when the project and `ARSENAL_HOME` are on different volumes (for example `D:` and `C:`), which failed with `EXDEV` before. Local installs no longer warn "Ignored malformed skills-lock.json" for lockfiles that do not exist, and the provenance lookup stops at the enclosing Git root or the home folder. In `--json` mode, usage errors (unknown command, missing argument, unknown option) print an `ok:false` envelope with code `invalid_arguments`. A bare-name install that cannot reach the skills catalog exits 5 (`network`) instead of reporting the skill as not found. Skills whose file or folder names differ only by case or Unicode normalization are rejected. When `get` fails part-way through several agent targets, the copies already written stay recorded in the lock; agents that share `.agents/skills` get one write. Stale-lock recovery no longer deletes a lock another process has just taken.

## 2026-12-10 — file:// installs are local copies; bare names adopt project skills

A Git install from a `file://` URL is recorded as `kind: local` in the library and project lockfiles, so no machine path is persisted and `push` no longer refuses the library; an older library entry gets an actionable `push` error, and `get` never copies such a URL into a project. `install <name>` now checks the project's agent skill folders (`.agents/skills`, `.claude/skills`, …) before the skills.sh catalog, so a skill installed by `npx skills` is adopted with its edits and its `skills-lock.json` provenance instead of being fetched again; differing copies in two folders are a conflict.

## 2026-12-09 — Project commands follow recorded agents

`status`, `update`, `remove`, and `list --project` now act on every agent recorded in `arsenal.lock.json` when `--agent` is omitted. Before, they used the detected agent, which changed as soon as `get --agent claude-code` created `.claude/`: `status` and `update` then ignored the `.agents/skills` copies, and `remove` deleted only one copy. `remove` refuses if any selected copy has local edits. `status` JSON adds `agents` and a per-row `agent` and keeps `agent`; `remove` returns one result per copy. `project.md` also records that full manual runs happen in a throwaway directory outside the repository.

## 2026-12-09 — Local runner in AGENTS.md and agent-independent smoke test

`init --runner local` now writes `arsenal` commands into the `AGENTS.md` block as well as Skill Finder; before, the block always used npx. The packed smoke test removes agent-detection variables so it passes inside a coding-agent session.

## 2026-12-09 — Runner versioning policy

`project.md` §8 records the decision: generated Finder and `AGENTS.md` commands use `@latest` before 1.0 and the major range (`@1`) from 1.0, breaking command changes require a new major, and projects change major only through `init --replace`. Documentation only; behavior is unchanged.

## 2026-12-09 — Finder runs the latest CLI

`init` now writes `npx --yes skill-arsenal@latest` into Skill Finder and the `AGENTS.md` block instead of pinning the version that ran `init`, and the README examples use `@latest` so npx does not reuse an older cached copy. New releases must stay backward compatible with the commands those files use. Projects initialized with a pinned Finder keep it until `init --replace` is run for all their agent targets.

## 2026-12-09 — Read-only push preview and skill directory provenance

A `push` preview no longer rewrites `registry.json`; it reports `catalogCurrent: false` when publishing will regenerate the catalog. Installing a skill adopted from a `skills-lock.json` whose `skillPath` names `SKILL.md` now records the skill directory, as the lockfile contract specifies. Existing library lock entries are not rewritten.

## 2026-12-09 — Push previews large libraries

`push` failed with `stdout maxBuffer length exceeded` (reported as a network error, exit 5) when the staged diff exceeded 1 MiB, as on the first push of a library with many skills. The preview now shows a per-file summary; `--diff` shows the full patch. Push reads Git output with a 64 MiB cap, and Git output overflow anywhere is reported as a validation rejection (exit 6) instead of a network failure.

## 2026-11-28 — Shelf adoption

`init` creates or appends a marked block in the project's `AGENTS.md` and leaves the rest of the file alone. `install` follows a symlinked skill directory, copies the file bytes, and records Git provenance when a matching `skills-lock.json` or `.skill-lock.json` entry is usable. An invalid commit, a path that escapes, or a missing lock stays a local copy. The README leads with `npx --yes skill-arsenal`.

Verified with `pnpm check` (exit 0: 85 passed, 1 skipped). No live agent session was run.

## 2026-11-28 — Publish 0.1.0 and Skill Finder probe

`skill-arsenal@0.1.0` is on npm. `pnpm build` marks `dist/cli.js` executable, and the package bin path is `dist/cli.js`. A temp SvelteKit app used `npx --yes skill-arsenal@0.1.0` to install the `sveltekit` skill into a dedicated `ARSENAL_HOME` and to write `AGENTS.md` plus Skill Finder. A clean-context agent, asked only to add an About route, ran `search` and `get` and copied that skill into the project before adding `src/routes/about/+page.svelte`.

Verified with `npm view skill-arsenal version` (`0.1.0`) and `pnpm check` (exit 0: 85 passed, 1 skipped). The developer’s `~/.arsenal` was not created.
