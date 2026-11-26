# Goal-workflow Task spawn context

Specialists are **named agents** under `.cursor/agents/`. When spawning, set Task
`subagent_type` to the agent name and put **run context only** in `prompt` —
do not paste a second copy of the agent’s hard rules.

| Role | `subagent_type` | Agent file |
|------|-----------------|------------|
| Implementer | `implementer` | `.cursor/agents/implementer.md` |
| Reviewer | `reviewer` | `.cursor/agents/reviewer.md` |
| Corrector | `fixer` | `.cursor/agents/fixer.md` |
| Verifier | `verifier` | `.cursor/agents/verifier.md` |

**Always:**

- Prefer `run_in_background: true` for Reviewer / Fixer / Verifier.
- **Do not** pass Task `model` — agent frontmatter (`composer-2.5[fast=false]`) applies.
- Resolve paths from the workspace root. Never hardcode a machine home path.
- Templates: `.cursor/skills/goal-workflow/templates.md`.

**Mode A-light:** do **not** spawn Reviewer / Fixer / Verifier by default.
Orchestrator (or one `implementer` Task) runs package tests/lint as the Verifier
gate. Escalate only if the user asks for review or Critical risk appears.

**Fixer:** skip when `review_results.md` has zero Critical, High, or
Medium-in-scope `open` findings.

---

## Implementer (`subagent_type: implementer`)

```text
Run context for Implementer (.cursor/agents/implementer.md).

- Repo root: <REPO_ROOT>
- Goal: <absolute path to .cursor/workflow/GOAL.md>
- Tasks file: <absolute path to .cursor/workflow/tasks.md>
- Task IDs this turn: <T1, T2, …> (must already be status started)
- Explicit Instructions per task:
  <for each id: files/functions to write or edit, expected shape/behavior, edge cases, Done when>
- Architecture verify bullets: root architecture.md for G-id <G?>
- Optional blockers file: .cursor/workflow/progress.md

Return: per-task met | blocked | partial, evidence, files touched.
```

---

## Reviewer (`subagent_type: reviewer`)

```text
Run context for Reviewer (.cursor/agents/reviewer.md).

Also load if present: .cursor/skills/reviewer/SKILL.md
Optional depth: .cursor/agents/reviewer-checklist.md

- Repo root: <REPO_ROOT>
- Goal: <absolute path to .cursor/workflow/GOAL.md>
- Tasks: <absolute path to .cursor/workflow/tasks.md>
- Write findings to: <absolute path to .cursor/workflow/review_results.md>
- Templates: .cursor/skills/goal-workflow/templates.md
- Phase: review
- Scope / touched paths: <PATHS OR “branch / uncommitted changes for this goal”>
- Goal summary: <one paragraph>

Return: verdict, open counts by severity, Critical/High ids, suggested fix order.
```

---

## Fixer / Corrector (`subagent_type: fixer`)

```text
Run context for Fixer (.cursor/agents/fixer.md). Workflow role name: Corrector.

- Repo root: <REPO_ROOT>
- Goal: <absolute path to .cursor/workflow/GOAL.md>
- Tasks: <absolute path to .cursor/workflow/tasks.md>
- Sole fix list: <absolute path to .cursor/workflow/review_results.md>
- Templates / CHANGELOG schema: .cursor/skills/goal-workflow/templates.md
- Fix Medium in-scope: yes
- Fix Low: <yes | no>  ({{FIX_LOW}})

If there are no open Critical/High/Medium-in-scope findings, stop and report nothing to fix.

Return: finding ids fixed / skipped, files touched, CHANGELOG one-liner.
```

---

## Verifier (`subagent_type: verifier`)

```text
Run context for Verifier (.cursor/agents/verifier.md).

Also load if present: .cursor/skills/reviewer/SKILL.md

- Repo root: <REPO_ROOT>
- Goal: <absolute path to .cursor/workflow/GOAL.md>
- Tasks: <absolute path to .cursor/workflow/tasks.md>
- Findings: <absolute path to .cursor/workflow/review_results.md>
- Fix log: <absolute path to .cursor/workflow/CHANGELOG.md>
- Templates: .cursor/skills/goal-workflow/templates.md
- Mode: <A | A-light | B>
- Touched / focus paths: <PATHS>
- Test gate when in scope: pnpm --filter @goob/api test ; pnpm --filter @goob/mobile test
  (non-zero exit ⇒ Success signals unmet)

Do not edit tasks.md, root architecture/changelog/progress, or product code.
Propose residue bullets (Backlog + Expires +30d for Low/Question) for the orchestrator to write into .cursor/workflow/progress.md.

Return: per-task status recommendation, success-signal scorecard, open Critical/High, residue bullets, goal achieved yes|no|partial.
```
