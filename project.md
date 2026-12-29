# Skill Arsenal

## Product specification and implementation architecture

**Status:** Proposed v0.1 design · **Package:** `skill-arsenal` (availability
unconfirmed) · **Executable:** `arsenal`

> Equip your agents. Anywhere.

## 1. Executive summary

Skill Arsenal is a local-first, agent-agnostic skill manager for developers. It
maintains a reusable personal library of Agent Skills, synchronizes that library
through a user-owned Git repository, and enables coding agents to discover and
materialize relevant skills into projects as development progresses.

The defining workflow is **discover globally, install locally, share through
Git**. A developer's global library is a source of reusable capabilities; a
project's committed skills are its reproducible development guidance.
Collaborators must be able to use those project skills without installing
Arsenal.

Arsenal is not a runtime dependency, hosted marketplace, agent framework or LLM
router. The existing coding agent makes contextual selection decisions. The CLI
provides deterministic discovery, installation, provenance and synchronization.

## 2. Goals and non-goals

### Goals

- One-time setup and low-friction reuse across projects and machines.
- Import skills by name, Git repository, supported URL or local directory.
- Interactive human selection and non-interactive machine-readable agent
  commands.
- Progressive adoption: agents discover missing guidance and install approved
  skills into their own project skill directory.
- Self-contained project copies, including references, assets and scripts,
  suitable for version control.
- Explicit updates, conflict detection and reproducible revisions.
- Offline access to already installed skills.
- Support private repositories using existing Git credentials.

### Non-goals for v0.1

Hosted backend, accounts, public marketplace, MCP server, embeddings, dedicated
routing model, automatic script execution, automatic Git commits in application
projects, universal agent support and skill dependency resolution. Arsenal
cannot guarantee that agents obey instructions or that third-party skills are
safe.

## 3. Core mental model

```mermaid
flowchart TD
  R[Upstream skill repositories] -->|arsenal install| G[Personal global library]
  G <-->|arsenal push / pull| B[User-owned Git repository]
  F[Project Skill Finder] -->|arsenal list / search| G
  G -->|arsenal get| P[Project-local skill copies]
  P --> A[Coding agent reads skill]
  P -->|Developer commits| T[Shared project repository]
  T --> C[Collaborator without Arsenal]
```

There are three independent lifecycles: upstream acquisition, personal library
synchronization, and project adoption. Updating one must not implicitly mutate
another.

| Concept         | Meaning                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| Global library  | User-owned inventory of available skills                                 |
| Source registry | Named catalog or repository used to acquire skills                       |
| Skill Finder    | Meta-skill that teaches an agent to discover and install relevant skills |
| Project skill   | Complete local copy consumed by a coding agent                           |
| Lockfile        | Provenance and integrity metadata for managed copies                     |
| Adapter         | Agent-specific path and discovery behavior                               |

## 4. User journeys

### First machine

Run the latest published CLI without a global install:

```sh
npx --yes skill-arsenal@latest setup
npx --yes skill-arsenal@latest install sveltekit
npx --yes skill-arsenal@latest install https://github.com/example/skills --skill flutter
npx --yes skill-arsenal@latest push
```

`setup` creates storage, optionally configures a personal Git remote and records
preferred agents and source registries. No remote is required for local use.
Named installs resolve through configured catalogs; Arsenal must not silently
assume an official public registry exists.

### New project

```sh
cd my-project
npx --yes skill-arsenal@latest init --agent pi
```

The CLI installs Skill Finder. During a later task, the agent searches the
global inventory, proposes a relevant skill, obtains approval where required,
installs it locally and reads the installed copy. The developer reviews and
commits the resulting skill files.

### Manual selection

```sh
arsenal get
arsenal get sveltekit testing --agent pi
```

Without names, `get` opens a searchable multiselect. With names, it can run
deterministically. Existing project skills are identified before selection.

### New computer

```sh
npx --yes skill-arsenal@latest setup --repo git@github.com:example/my-skills.git
npx --yes skill-arsenal@latest pull
```

An existing personal library is restored, including source metadata. Credentials
and machine-specific settings are not restored from Git.

### Collaborator without Arsenal

Clone the application repository and open it with a compatible agent. Committed
skills remain directly readable. Skill Finder quietly skips discovery if Arsenal
is unavailable. No build, test or runtime command requires Arsenal. For a
different agent, equivalent skill placement may be necessary; cross-agent
discovery is not universal.

## 5. CLI specification

All commands below are proposed contracts, not existing executable
functionality.

| Command                                   | Contract                                                     |
| ----------------------------------------- | ------------------------------------------------------------ |
| `arsenal setup`                           | Initialize personal storage and optional remote              |
| `arsenal init`                            | Install Skill Finder in current project for selected agents  |
| `arsenal install <source>`                | Acquire into global library only                             |
| `arsenal install <source> --skill <name>` | Select a specific skill from a multi-skill source            |
| `arsenal install --all`                   | Import all current project skills into global library        |
| `arsenal get [names...]`                  | Copy global skills into project; interactive when omitted    |
| `arsenal list`                            | List global inventory                                        |
| `arsenal list --project`                  | List project skills and managed status                       |
| `arsenal search <query>`                  | Search local metadata; no network by default                 |
| `arsenal read <name>`                     | Read a global skill for inspection, not project adoption     |
| `arsenal remove <name>`                   | Remove managed project copy after integrity check            |
| `arsenal uninstall <name>`                | Remove global copy only                                      |
| `arsenal update [name]`                   | Explicitly update project copies from global inventory       |
| `arsenal update --global [name]`          | Fetch upstream revisions into global inventory               |
| `arsenal reindex`                         | Rebuild generated local catalog                              |
| `arsenal remote`                          | Show configured personal library remotes (read-only)         |
| `arsenal push`                            | Commit approved library changes and push personal Git remote |
| `arsenal pull`                            | Retrieve and merge personal library changes safely           |
| `arsenal status`                          | Show library, project and sync state                         |
| `arsenal doctor`                          | Diagnose Git, paths, adapters and configuration              |
| `arsenal source add <name> <url>`         | Register a named source catalog                              |
| `arsenal source list`                     | Show configured sources                                      |
| `arsenal source refresh [name]`           | Refresh cached remote catalogs                               |
| `arsenal source remove <name>`            | Remove source configuration, retain installed skills         |
| `arsenal search <query> --remote`         | Search cached remote catalogs                                |

The `arsenal` executable can be run as `npx --yes skill-arsenal@latest`; a global install is optional. The explicit `@latest` makes npx resolve the newest published release rather than reuse an older cached copy. `init` defaults to a Finder using that `@latest` npx command, and `init --runner local` generates an existing-executable-only Finder. Agents therefore always run the newest CLI: each release must keep the commands, flags and JSON contracts that Finder and `AGENTS.md` rely on working, adding backward-compatible handling instead of depending on a project-pinned version. From 1.0 the runner pins the major version instead; see the runner versioning policy in §8. Changing the Finder runner requires `init --replace` and selecting all previously installed agent targets; it must not make the lockfile claim unchanged targets were upgraded. npx package downloads require developer approval in agent-driven workflows and may not work offline; cached npm packages are not an offline guarantee.

Personal remote setup accepts `--repo <url>` (defaults to `origin`), `-n, --name <remote>` to add another remote, and `--replace-remote` to explicitly change a remote URL. Remote names are lowercase slugs. `push [remote]` and `pull [remote]` default to `origin` when omitted. Changing a URL alone must never change which remote is selected for synchronization. `remote` lists configured remotes without creating storage or contacting a server, masks anything in a URL that could be a credential, and succeeds with an empty list when none is configured. JSON data is `{ remotes: [{ name, urls, pushUrls }] }`.

Common flags: `--json`, `--non-interactive`, `--dry-run`, `--agent <id>`
(repeatable), `--project-dir <path>`, `--yes` where supported. `--yes` is not
permission to bypass agent sandbox or security controls. Non-interactive
ambiguous operations fail rather than prompting. Destructive overwrite requires
separate explicit authorization. JSON mode writes exactly one JSON response to
stdout; diagnostics go to stderr. No color or spinner in JSON mode.

Exit codes: 0 success; 1 unexpected error; 2 invalid arguments/configuration; 3
not found; 4 conflict; 5 network/authentication failure; 6 validation/security
rejection. Cancellation exits without mutation (130 for interrupt).

## 6. Storage architecture

Default home is `~/.arsenal/`, configurable via `ARSENAL_HOME`. Resolve home
with OS APIs, never hardcode a username.

```text
~/.arsenal/
  config.json             # machine-local, never synced
  library/                # dedicated Git working tree
    skills/
      sveltekit/
        SKILL.md
        references/
      flutter/
        SKILL.md
    registry.json         # published skill catalog
    library.lock.json     # synced provenance
    sources.json          # synced catalog definitions, no secrets
    .gitignore
  cache/
    index.json            # generated, disposable
    registries/           # cached remote catalogs
    downloads/
  locks/
  tmp/
```

Project example for Pi (adapter path to be verified against supported versions):

```text
my-project/
  .pi/skills/
    skill-finder/SKILL.md
    sveltekit/SKILL.md
    sveltekit/references/patterns.md
  arsenal.lock.json
  src/
```

Project copies are ordinary files, not symlinks to a user's home directory.
Finder and adopted skills are commit-worthy by default. The Finder contains no
machine paths, credentials or personal inventory snapshot. Users can explicitly
choose personal-only Finder placement; adopted shared skills remain tracked.
Never modify tracked ignore rules automatically. Warn if intended shared skills
are ignored by Git.

## 7. Data contracts

### Configuration (machine-local)

```json
{
  "schemaVersion": 1,
  "preferredAgents": ["pi"],
  "defaultSource": "personal",
  "syncRemote": "origin",
  "installPolicy": "confirm"
}
```

### Source registry configuration (`sources.json`)

A source registry is a Git repository containing a catalog of installable
skills. It can be public or private, owned by an individual or a team. No hosted
registry service is required. The personal synchronization repository is
distinct from upstream sources, but can also be registered as a source if it
publishes a catalog.

```json
{
  "schemaVersion": 1,
  "sources": [
    {
      "id": "personal",
      "url": "https://github.com/example/my-skills.git",
      "ref": "main"
    },
    {
      "id": "community",
      "url": "https://github.com/example/community-skills.git",
      "ref": "main"
    }
  ]
}
```

Source IDs are unique, lowercase slugs. URLs are Git repository URLs; refs are
branch, tag or commit selectors. Credentials remain in Git credential helpers or
SSH configuration, never in manifests. The example repositories are
illustrative, not real configured services.

### Remote registry repository layout

```text
my-skills/
  registry.json
  README.md
  skills/
    sveltekit/
      SKILL.md
      references/
        patterns.md
    flutter/
      SKILL.md
      scripts/
    testing/
      SKILL.md
```

The root `registry.json` is a portable catalog. It describes available skills;
the complete skill directories are the distributable artifacts. A catalog may
also point to skills in another Git repository. A repository without a catalog
may still be imported by explicit URL and directory discovery, but is not a
named registry until a catalog is generated or supplied.

### Remote registry manifest (`registry.json`)

```json
{
  "schemaVersion": 1,
  "name": "example-skills",
  "description": "Reusable development guidance",
  "skills": [
    {
      "id": "sveltekit",
      "name": "sveltekit",
      "description": "SvelteKit routing, server loading and form action conventions",
      "tags": ["sveltekit", "typescript", "frontend"],
      "version": "1.2.0",
      "license": "MIT",
      "source": { "kind": "local", "path": "skills/sveltekit" }
    },
    {
      "id": "flutter",
      "name": "flutter",
      "description": "Flutter architecture and offline-first development patterns",
      "tags": ["dart", "mobile", "offline"],
      "source": { "kind": "local", "path": "skills/flutter" }
    },
    {
      "id": "testing",
      "name": "testing",
      "description": "Unit and integration test design",
      "tags": ["testing", "quality"],
      "source": {
        "kind": "git",
        "url": "https://github.com/example/external-skills.git",
        "ref": "main",
        "path": "skills/testing"
      }
    }
  ]
}
```

In this manifest, `local` means relative to the catalog's own Git tree, not the
developer's local filesystem. For clarity, this is a registry locator type, not
the same as a local filesystem import in a lockfile.

| Field                 | Requirement                                                            |
| --------------------- | ---------------------------------------------------------------------- |
| `schemaVersion`       | Required integer; v0.1 supports 1 only                                 |
| `name`                | Required non-empty catalog name                                        |
| `description`         | Optional catalog description                                           |
| `skills`              | Required array, possibly empty                                         |
| `id`                  | Required unique lowercase slug within catalog                          |
| `name`, `description` | Required; must match the fetched SKILL.md frontmatter                  |
| `tags`                | Optional string array, default empty                                   |
| `version`             | Optional semantic version label; not an integrity guarantee            |
| `license`             | Optional SPDX identifier or declared license text identifier           |
| `source`              | Required discriminated union: local relative path, or Git URL/ref/path |

Validate with Zod and publish a JSON Schema for authoring. Reject unsupported
schema versions, duplicate IDs (including case-fold collisions), invalid paths
and malformed source records. Use relative POSIX paths in serialized data;
resolve with platform-native filesystem APIs. Reject traversal, absolute paths,
escaping symlinks and Windows-incompatible path components. Limit catalog size
and entry count. Treat all catalog data as untrusted. Catalog descriptions help
discovery; actual skill content and license must be inspected independently. Git
revisions and content hashes, not version labels, establish reproducibility.

### Registry resolution and lifecycle

Proposed additional CLI contracts:

```sh
arsenal source add personal https://github.com/example/my-skills.git
arsenal source list
arsenal source refresh personal
arsenal search sveltekit --remote --json
arsenal install personal:sveltekit
arsenal install sveltekit
arsenal source remove personal
```

- `source add` validates and caches a catalog without installing any skills;
  `source refresh` explicitly fetches its configured ref and validates a
  replacement before publishing it to the cache. Failed refresh retains the last
  valid snapshot and reports staleness.
- `search` remains local by default. `--remote` searches configured cached
  catalogs; refresh is separate and explicit. Offline cache misses produce a
  clear error or warning, not fabricated results.
- Qualified names select one source directly. Bare names resolve against
  configured sources; a unique match is accepted. Multiple matches require
  explicit qualification (or an explicitly configured default source if it
  contains the match). Never silently select an arbitrary source.
- Resolve catalog ref to a commit first. For catalog-relative skills, obtain
  files from that same commit, not a second moving branch lookup. For external
  Git locators, independently resolve and record the upstream commit. Validate
  the selected skill and record both catalog provenance and actual upstream
  provenance in the library lockfile. No scripts are executed.
- `source remove` removes the catalog configuration/cache only; already
  installed global and project skills remain intact.
- Local IDs remain unique. Installing different content under an existing ID is
  a conflict; do not silently overwrite it. Namespaced local IDs and aliasing
  can be added later if needed.

### Publishing the personal library

`arsenal push` generates a root `registry.json` from the shareable library
skills and their validated frontmatter before committing the dedicated library
Git working tree. Paths in the published catalog point to the copied skill
directories in that repository, while `library.lock.json` retains original
upstream provenance. This makes a personal backup usable as a registry by
another developer without requiring access to every original upstream source.
Only publish content the user is authorized to redistribute; private
repositories do not eliminate license obligations. If permission is unknown,
warn and require explicit review before publishing. Never publish credentials,
machine-local configuration, caches or absolute paths.

`arsenal pull` validates the fetched library and catalog, checks integrity
against its lockfile, then rebuilds the machine-local discovery index. It does
not install skills into application projects. Manual edits to skills require an
explicit integrity reconciliation before publishing; the generated catalog must
reflect current content.

The personal Git tree therefore contains `skills/`, `registry.json`,
`library.lock.json`, `sources.json` and `.gitignore`. The disposable local
discovery index remains separate at `cache/index.json`; cached remote catalogs
live under `cache/registries/<source-id>/` with a resolved commit and
last-refresh metadata. The project lockfile remains independent. The Finder
searches installed global skills only by default and materializes selected
skills into the project; remote acquisition is an explicit additional action.

### Global library lockfile

```json
{
  "schemaVersion": 1,
  "skills": {
    "sveltekit": {
      "source": {
        "kind": "git",
        "url": "https://github.com/example/skills",
        "path": "skills/sveltekit",
        "ref": "main",
        "revision": "<resolved-commit-sha>"
      },
      "contentHash": "sha256:<digest>",
      "license": "MIT",
      "catalog": {
        "id": "community",
        "url": "https://github.com/example/catalog.git",
        "revision": "<catalog-commit-sha>"
      }
    }
  }
}
```

The optional catalog field records named-registry provenance; direct URL imports
omit it. Local imports use a distinct source kind and may be non-updatable.
A Git install from a `file://` URL is recorded as a local import too: that URL
names a folder on one machine, and the files and content hash are what the
library preserves. Reinstalling the same skill from another source records
that source. Bare-name installs adopt a copy already in the current project's
agent skill folders before consulting a catalog. Do
not persist absolute machine paths in synced metadata. License is optional
metadata, not proof of permission to redistribute.

### Generated discovery index

```json
{
  "schemaVersion": 1,
  "skills": [
    {
      "id": "sveltekit",
      "name": "sveltekit",
      "description": "SvelteKit development conventions",
      "tags": ["typescript", "frontend"],
      "contentHash": "sha256:<digest>"
    }
  ]
}
```

Extract name and description from SKILL.md YAML frontmatter; tags are optional
Arsenal metadata. The index is a cache, not the source of truth. Rebuild after
mutation, pull or detected manual edits. For small libraries, scan frontmatter
at list/search time if cache invalidation is uncertain.

### Project lockfile

```json
{
  "schemaVersion": 1,
  "skills": {
    "sveltekit": {
      "source": {
        "kind": "git",
        "url": "https://github.com/example/skills",
        "revision": "<resolved-commit-sha>",
        "path": "skills/sveltekit"
      },
      "contentHash": "sha256:<digest>",
      "targets": [{ "agent": "pi", "path": ".pi/skills/sveltekit" }]
    }
  }
}
```

All project paths are relative, normalized and validated. Hash sorted relative
file paths and file bytes using an unambiguous length-prefixed encoding; exclude
filesystem timestamps. Define executable-mode handling explicitly and test
cross-platform behavior. A lockfile records provenance; the committed files
themselves are the reproducible artifact. Never overwrite unmanaged or locally
modified content without review.

### Agent JSON contract

```json
{
  "schemaVersion": 1,
  "ok": true,
  "data": {
    "skills": [
      {
        "id": "sveltekit",
        "description": "SvelteKit development conventions",
        "installedInProject": false
      }
    ]
  },
  "warnings": []
}
```

Errors use `ok:false` and `error:{code,message,details}`. Installation responses
include target paths, hashes and action status (`installed`, `unchanged`,
`conflict`). Stable codes matter more than wording.

## 8. Skill Finder design

The Finder is a small meta-skill, not a generated list of every global skill.
It obtains current inventory dynamically, so installing a global skill
immediately makes it discoverable to every initialized project. `reindex`
repairs the cache; no project Finder rewrite is needed for library changes.
The selected CLI runner is recorded in the project skill; changing it requires
an explicit `init --replace`. The npx runner uses `skill-arsenal@latest`, so a
new CLI release needs no Finder rewrite and must stay backward compatible with
the commands the Finder uses. A release may still improve the Finder or `AGENTS.md`
block wording (decided 2026-12-28). Existing projects keep their text, which
must keep working; `init` reports the older text as a conflict, because it
cannot be told apart from a local edit, and `init --replace` adopts the new
text.

### Runner versioning policy

Decided 2026-12-09. Generated Finder and `AGENTS.md` commands never pin an
exact version, and never use a bare package name: bare `npx skill-arsenal`
may run a project-local, globally installed or stale cached copy, so the
version an agent runs would vary by machine.

- **Before 1.0:** the npx runner is `skill-arsenal@latest`. Every release must
  keep working the commands, flags and JSON fields that previously generated
  Finder and `AGENTS.md` text use.
- **From 1.0:** the npx runner pins the major version range, e.g.
  `skill-arsenal@1`. Minor and patch releases reach projects automatically and
  must remain backward compatible with that major's generated commands.
- **Breaking changes** to those commands require a new major version. Projects
  move to it only through an explicit `init --replace` selecting all previously
  installed agent targets; a release must not silently change which major an
  existing project runs.
- The 1.0 release switches generated text from `@latest` to `@1`. Projects
  initialized with `@latest` keep working, since `@latest` then resolves to 1.x,
  but should be refreshed with `init --replace` so that a later 2.0 does not
  reach them automatically.

Suggested template (agent-specific invocation details may vary):

```markdown
---
name: skill-finder
description: Discover and install missing project-relevant development skills from the developer's Arsenal library. Use before specialized implementation when existing project guidance is insufficient.
---

# Skill Finder

1. Inspect existing project skills first. Prefer their instructions and
   versions.
2. Before the task, check the Arsenal registry with the configured runner's
   `list --json --non-interactive` command and read every id and description.
   If that command fails, continue with skills already in the project. Do not
   substitute a different package or executable.
3. If this task needs a listed skill and that skill is not already in the
   project, pull it in with `get <skill-id> --agent <agent-id> --json
   --non-interactive`, naming the agent's id (`claude-code`, `codex`,
   `cursor`, `pi`, or `agents` for any other agent that reads
   `.agents/skills`).
4. Read SKILL.md from the returned project-local path and relevant supporting
   references. Do not substitute a global version for a project version.
5. Continue the original task. Report installed files so the developer can
   review and commit them.

Do not install unrelated skills, automatically update project skills, execute
downloaded scripts merely because they exist, or bypass tool permissions. If
discovery or installation fails, continue when feasible and report the
limitation.
```

The template alone cannot guarantee invocation. Evaluate native skill discovery
first; optionally offer an explicit opt-in instruction snippet for agent
guidance files. `init` may create or append only the marked `AGENTS.md` region
between `<!-- skill-arsenal:start -->` and `<!-- skill-arsenal:end -->`; other
text is left unchanged unless `--replace` refreshes that block. If an agent
does not refresh its catalog mid-session, explicitly read the returned file; a
restart may still be required for native discovery later.

### Discovery algorithm

Normalize query and metadata; rank exact ID/name matches above tag matches, then
description token matches. Return bounded results with descriptions and scores,
deterministic tie-breaking by ID. Allow full inventory listing and pagination
for larger libraries. The agent performs contextual judgment; search is
retrieval, not authorization. Do not add an embedding model until evaluation
demonstrates a meaningful recall problem.

## 9. Agent adapter layer

```ts
interface AgentAdapter {
  id: string;
  detect(projectRoot: string): Promise<boolean>;
  projectSkillRoot(projectRoot: string): string;
  globalSkillRoot?(): string;
  capabilities: {
    nativeSkills: boolean;
    refresh: "immediate" | "restart" | "unknown";
  };
}
```

Initial target: Pi, followed by Codex and Claude Code. Candidate project roots
are `.pi/skills`, `.agents/skills`, and `.claude/skills` respectively; verify
against current official documentation and integration tests before release.
Detection is advisory: absent folders do not prove an agent is absent. Explicit
`--agent` overrides detection. If ambiguous, prompt interactively or fail
non-interactively. Deduplicate targets that share a directory. Never install
outside the resolved project root.

Detection chooses where new copies go (`get`, `init`). Commands that act on
existing copies (`status`, `update`, `remove`, `list --project`) use the agents
recorded in the project lockfile when `--agent` is omitted, and fall back to
detection only when nothing is recorded. Detection alone must never narrow them,
because Arsenal itself creates agent folders: after `get --agent claude-code`
adds `.claude/`, a detection-only command would silently ignore the
`.agents/skills` copies. `remove` checks every selected copy for local edits
before deleting any of them.

Use a single installation engine for all adapters. Multiple physical copies are
acceptable for v0.1, but track each and detect divergence. Do not assume a skill
authored for one agent is compatible with all agents; flag agent-specific tools
and dependencies where known.

## 10. Acquisition and installation pipelines

### Remote to global (`install`)

1. Parse and validate source (name, Git URL, supported repository shorthand, or
   local path).
2. Resolve source and revision; clone/fetch into temporary storage using
   argument arrays, not shell interpolation.
3. Discover candidate skill directories; present selection or require `--skill`
   when ambiguous.
4. Validate frontmatter, filenames, directory boundaries, file sizes and
   redistribution warnings.
5. Compute content hash; compare with existing library entry.
6. Stage complete skill directory, then publish under a library mutation lock;
   update lockfile and invalidate index.
7. Return structured result. Identical content is a no-op; different content
   under same ID is a conflict unless explicitly resolved.

Git repository URLs are the initial remote format. Arbitrary web pages, archives
and raw file URLs should be rejected until explicitly supported with safe
parsers. Never execute source-provided scripts during acquisition.

`install --all` is an explicit reverse convenience operation: scan the resolved project's supported agent skill directories (`.agents/skills` and `.claude/skills`), preflight skill contents, reject duplicate IDs and conflicts, then import self-contained copies into the global library. It does not automatically sync or change the project. `--replace` is required for different existing global content; `--project-dir` may select another project. Do not scan unrelated project files or silently choose between duplicated IDs. `install <source>` remains a single-skill operation.

### Global to project (`get`)

1. Resolve project root (explicit path or Git root, otherwise current directory)
   and adapter targets.
2. Resolve requested global IDs; no implicit network fetch.
3. Compare destination content and project lock metadata.
4. Preview new files, conflicts and warnings; obtain applicable approval.
5. Stage complete directory copies, validate hashes, publish and update project
   lockfile.
6. Return actual project-relative paths for agent reading.

Do not copy only SKILL.md: relative references, scripts and assets are part of
the skill. Do not auto-run scripts or install their dependencies. For
multi-target writes, preflight all targets, journal changes and roll back on
failure where possible. Atomic rename is only a per-path primitive, not a
multi-file transaction. Recover interrupted operations on next invocation.

## 11. Updates, drift and synchronization

### Update policy

Global update resolves the recorded upstream ref, fetches candidate content,
validates it and reports changes. Project update copies a chosen global revision
only on explicit request. Project copies remain unchanged after global install,
uninstall, pull or update. Local modifications cause a conflict; provide diff
and explicit replace/keep options. `status` reports missing, modified, unmanaged
and outdated targets. Never silently delete unmanaged skills.

### Personal Git synchronization

Only `~/.arsenal/library/` is a Git working tree. Use native Git and the user's
SSH agent or credential helper. Do not store tokens in URLs, config or logs.
`push` defaults to a no-commit, no-upload diff preview. Explicit
`--approve-redistribution` authorizes committing the validated, allowlisted library
paths and pushing normally, after the developer has reviewed sharing rights.
`push` previews against the remote's last-known revision (recorded by pull and
push), not only HEAD, so content merged into an unpublished local commit is still
reviewed before upload.

`pull` integrates the remote with the live library, including uncommitted changes
and libraries filled in before they were connected to a remote. It clones into
temporary storage without checkout, preflights Git tree paths and sizes, checks
out and validates the candidate's lockfile, catalog and files, then replaces the
library under a recoverable transaction marker while retaining local refs and
machine configuration. The local library must itself be valid: a skill edited in
place without `install` is a conflict, never merged.

When the remote is not simply ahead, pull reconciles per entry rather than per
text line: a three-way comparison of skills (by ID, using their lockfile records),
sources (by ID) and `.gitignore` against the Git merge-base. An entry only one
side changed takes that side; identical changes agree. Without a merge-base
(unrelated histories, such as two machines that each built a library before
sharing a remote) the base is empty, so every entry from both sides is kept and
only same-ID, different-content entries conflict. Conflicts fail the pull with
nothing changed and name the entries; `--prefer local|remote` settles all of them
explicitly. `registry.json` is regenerated, never merged. If the local branch has
commits the remote lacks, pull records a two-parent Arsenal merge commit so the
next push fast-forwards; otherwise the branch moves to the remote revision and
kept local work stays uncommitted for push to preview. Pull never uploads, and
neither command force-pushes or hard-resets. Validate pulled content before
making it available to agents. If
push fails after local commit, retain the commit and report that it has not been
uploaded.

Git is backup and transport, not a trust boundary. A private repository does not
imply trusted content. Do not automatically sync on every command; explicit
push/pull is simpler and predictable. Offline operations use the current local
snapshot.

## 12. Security and privacy

Threat model: malicious upstream skill, compromised sync repository, path
traversal, symlink escape, prompt injection, secret leakage, unsafe scripts,
destructive overwrite and concurrent mutation.

| Risk                | Control                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Path traversal      | Reject absolute paths, parent traversal and paths escaping allowed roots; validate real paths |
| Symlink escape      | Reject symlinks and special files in imported skills in v0.1                                  |
| Command injection   | Spawn Git with argument arrays; validate refs and URLs; disallow unsafe transports            |
| Resource exhaustion | Bound clone time, file count, total bytes and individual file size                            |
| Prompt injection    | Treat descriptions and skill content as untrusted; preserve agent permission boundaries       |
| Arbitrary execution | No automatic scripts, hooks, dependency installs or source commands                           |
| Secret leakage      | No credential persistence; redact logs; review sync diff; exclude local config/cache          |
| Overwrite           | Hash checks, conflict errors, explicit replacement and recovery journal                       |
| Supply chain        | Pin resolved commits and hashes; show source and license; do not claim hashes prove safety    |
| Concurrent mutation | Per-library and per-project locks, atomic file replacement, stale-lock recovery               |

Restrict Git protocols and disable recursive submodules and source-controlled
execution paths; audit Git configuration interactions. Validate YAML with a safe
parser and schema. Review licenses before redistributing third-party skills into
shared projects. A user may have permission to use a private skill but not to
commit it into a public repository. Provide a warning and an explicit
personal-only alternative when redistribution is unclear. No telemetry by
default.

## 13. Implementation architecture

Recommended stack: Node.js supported LTS, TypeScript strict mode, Commander,
Clack, Zod, safe YAML parser, native Git subprocess, Vitest. Use npm
distribution and a shebang executable. No database or backend required.

```text
src/
  cli.ts
  commands/             # argument parsing and presentation
  application/          # install, get, update, sync use cases
  domain/               # skill, source, lockfile, errors
  library/              # inventory, metadata, index
  project/              # root resolution, copies, drift
  sources/              # Git and local source providers
  agents/               # adapter interface and implementations
  git/                  # safe subprocess wrapper
  storage/              # paths, locks, transactions, hashing
  security/             # validation and redaction
  templates/            # bundled Skill Finder
  output/               # JSON and terminal presenters
  config/
tests/
  unit/
  integration/
  e2e/
  fixtures/
```

Keep CLI parsing separate from use cases so agent-facing JSON and interactive
prompts share behavior. Inject filesystem/Git abstractions where useful for
tests; avoid unnecessary framework layers. Use typed domain errors mapped to
stable exit codes. Package the template with the build; test the actual npm
tarball, not just source execution.

```json
{
  "name": "skill-arsenal",
  "version": "0.1.0",
  "type": "module",
  "bin": { "arsenal": "./dist/cli.js" },
  "files": ["dist", "README.md", "LICENSE"]
}
```

Package name and executable collision checks are release gates. Use a scoped
package if the unscoped name is unavailable.

## 14. Testing and evaluation

Unit tests: metadata validation, source parsing, search ranking, hash
determinism, path safety, conflict detection, JSON schemas and adapter
resolution. Integration tests: temporary Git remotes, clone/push/pull, divergent
histories, offline local operations, multi-skill repositories, modified targets,
interrupted writes, concurrent processes, private credential failure. End-to-end
tests: install packed npm tarball on Linux, macOS and Windows; include WSL and
paths with spaces; initialize project, acquire skill, materialize it, commit and
clone into an environment without Arsenal. The current CI matrix runs checks,
build and packed-package smoke tests on native Linux, macOS and Windows. Publishing waits for Linux and
Windows only; macOS runs alongside without gating a release, because hosted
macOS runners are not always acquired (decided 2026-12-29). WSL
coverage and actual agent evaluation remain separate release gates.

Full manual runs, meaning a packed-tarball journey or an agent evaluation
rather than the automated suite, run in a throwaway directory outside this
repository, such as `~/projects/temp/test-skill-arsenal/`, which is deleted
afterwards. Running inside the repository lets an agent read the repository's
own `AGENTS.md`, source and specification, which describe Arsenal and Skill
Finder and so contaminate the evaluation. Use a dedicated `ARSENAL_HOME`, never
the developer's library, and remove agent-detection environment variables from
CLI runs unless the agent itself is under test.

Agent evaluation is a separate release concern. Build a fixture library with
relevant, irrelevant and conflicting skills. Run representative tasks against a
baseline without Finder and a variant with Finder. Record invocation rate,
relevant skill recall, irrelevant installations, approval compliance, actual
reading/use of installed guidance, task success, token overhead and latency.
Repeat across supported agents and model versions; do not infer reliability from
a single demo.

Proposed acceptance targets (not measured): at least 90% Finder invocation on
tasks requiring missing guidance, at least 90% correct relevant selection on
labeled fixtures, zero unauthorized writes or overwrites, and successful
collaborator use without Arsenal on every supported fixture. Revise thresholds
after baseline measurement. Local listing should feel immediate; benchmark
before committing to a numerical latency SLA.

## 15. Delivery roadmap

| Phase              | Deliverable                                              | Exit criterion                                       |
| ------------------ | -------------------------------------------------------- | ---------------------------------------------------- |
| 0: feasibility     | Pi Finder prototype and fake/local inventory             | Agent reliably discovers, installs and reads a skill |
| 1: core CLI        | setup, local/Git install, list, search, get, init        | Complete local-to-project journey, JSON contract     |
| 2: reproducibility | lockfiles, hashes, remove, status, explicit update       | No silent drift; collaborator clone works            |
| 3: portability     | push/pull, source metadata, recovery                     | Second-machine restore and safe divergence handling  |
| 4: release         | additional adapters, security tests, docs, npm packaging | Supported platform matrix and evaluation gates pass  |
| Later              | profiles, richer catalogs, optional semantic retrieval   | Evidence of user need and measured improvement       |

Suggested initial issues: define schemas; build path resolver; implement skill
parser; implement local import; add global inventory; implement project copy;
create Pi adapter; bundle Finder; run agent evaluation; add Git import; add
lockfiles and drift; implement sync; package and test. Do not prioritize a
dashboard before the agent workflow is validated.

## 16. Product acceptance scenario

A developer installs Arsenal, imports SvelteKit and testing skills, configures a
private Git remote and pushes the library. They initialize a clean project with
only Finder. An agent receives a SvelteKit task, discovers the relevant skill,
requests approval, copies it locally and reads it. The developer commits the
project skill and lockfile. A second developer clones the project without
Arsenal and can read the same skill. A third machine restores the personal
library via pull. Updating the global SvelteKit skill leaves the project copy
unchanged. An explicit project update reports the diff and refuses to overwrite
local modifications without authorization.

If this scenario works reliably, the core product promise is delivered.

## 17. Open decisions and assumptions

- Package name availability and executable conflicts have not been independently
  confirmed for release.
- CLI naming, storage schemas, approval defaults and exit codes are design
  proposals, not finalized public contracts.
- Whether Finder is committed or personal-only should be configurable; default
  proposed here is committed, with graceful fallback.
- Exact agent paths, refresh behavior and cross-agent compatibility require
  verification.
- Source catalog format, licensing UX, Git conflict recovery and transaction
  journal details require implementation-level decisions.
- Existing competing tools have not been source-audited; progressive adoption is
  a product focus, not a verified exclusive feature.
- No prototype, benchmark or security audit has been performed for this
  document.

## 18. Guiding principles

1. Global availability is not project adoption.
2. Existing project guidance wins over personal global versions.
3. Shared skills are complete, portable files.
4. Arsenal is optional for collaborators and never required at runtime.
5. Agents select; deterministic tooling installs; humans retain control.
6. Explicit updates beat silent drift.
7. Git is sufficient until evidence shows otherwise.
8. Optimize for the developer who installs Arsenal once and rarely thinks about
   it again.
