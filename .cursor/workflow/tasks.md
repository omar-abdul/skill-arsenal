# Tasks

> Orchestrator owns status transitions after evidence.
> Status: `pending` | `started` | `blocked` | `completed` | `skipped` | `cancelled`

## Task list

### T1 — Pack dry-run

| Field | Value |
|-------|-------|
| **id** | T1 |
| **status** | completed |
| **depends_on** | — |
| **Done when** | After `pnpm build`, `npm pack --dry-run` exits 0 and the file list includes `dist/cli.js`, `README.md`, `LICENSE`, and `package.json`, and excludes `tests/`, `.cursor/`, and any env or credential file. |

**Description:** Build `dist` from `tsconfig.build.json`. Run the pack dry-run from the repository root. Stop before publish if the tarball contains source tests, workflow files, or secrets.

**Evidence:** `pnpm build` then `npm pack --dry-run` on 2026-11-28. Tarball `skill-arsenal-0.1.0.tgz`, 186 files, includes `dist/cli.js`, `README.md`, `LICENSE`, and `package.json`. No `tests/`, `.cursor/`, or env files. npm account `beez_dolphins24`.

---

### T2 — Publish 0.1.0

| Field | Value |
|-------|-------|
| **id** | T2 |
| **status** | completed |
| **depends_on** | T1 |
| **Done when** | `npm publish` exits 0 and `npm view skill-arsenal version` prints `0.1.0`. |

**Description:** Publish the packed package with the logged-in npm account. Do not bump the version. Do not print the npm token.

**Evidence:** After the account holder completed publish, `npm view skill-arsenal version` printed `0.1.0` on 2026-11-28.

---

---

### T3 — Temp project init

| Field | Value |
|-------|-------|
| **id** | T3 |
| **status** | completed |
| **depends_on** | T2 |
| **Done when** | A new directory outside this repo has a small project, one skills.sh skill in a dedicated `ARSENAL_HOME`, `AGENTS.md` containing `<!-- skill-arsenal:start -->`, and `.agents/skills/skill-finder/SKILL.md`. The developer’s real `~/.arsenal` is unchanged. |

**Description:** Use `npx --yes skill-arsenal@0.1.0` for `install` and `init`. Choose a skill whose description matches a concrete project task. Record the skill id and the temp paths.

**Evidence:** `/tmp/arsenal-probe/app` is a small SvelteKit app. `ARSENAL_HOME=/tmp/arsenal-probe/home npx --yes skill-arsenal@0.1.0 install sveltekit` stored `bobmatnyc/claude-mpm-skills` skill `sveltekit`. `init` wrote `AGENTS.md` with `<!-- skill-arsenal:start -->` and `.agents/skills/skill-finder/SKILL.md`. `~/.arsenal` does not exist.

---

### T4 — Clean-context invocation

| Field | Value |
|-------|-------|
| **id** | T4 |
| **status** | completed |
| **depends_on** | T3 |
| **Done when** | A new subagent whose prompt does not mention Arsenal, skills.sh, or the skill id is asked to do the matching task in the temp project. The report quotes whether it ran `skill-arsenal search` or `get`, and whether the skill directory appeared under the project. |

**Description:** Give a direction only, such as adding a route in a SvelteKit-shaped project. Do not tell it to read `AGENTS.md` or run a CLI. Pass `ARSENAL_HOME` in the environment so the published CLI sees the probe library.

**Evidence:** Clean-context agent `bc-5a07c49d-c11f-5a21-bb1a-67200f3bad2a` was asked to add an About route. The prompt did not name Arsenal or `sveltekit`. It ran `npx --yes skill-arsenal@0.1.0 search "sveltekit about route"` and `npx --yes skill-arsenal@0.1.0 get sveltekit --agent cursor`. The project now has `src/routes/about/+page.svelte` and `.agents/skills/sveltekit/SKILL.md`. `arsenal.lock.json` lists `skill-finder` and `sveltekit`.

---

## Legend

| Status | Meaning |
|--------|---------|
| pending | Defined, not started |
| started | In progress |
| blocked | See `.cursor/workflow/progress.md` |
| completed | Done when met; Verifier agrees (or no Critical residue) |
| skipped / cancelled | Requires user acknowledgment |
