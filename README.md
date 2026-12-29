# Skill Arsenal

Arsenal keeps a personal library of agent skills on your machine and copies the ones you want into a project. The project copy is ordinary files. People who clone the project can read those skills without installing Arsenal.

The CLI executable is `arsenal`; no global installation is required.

## Why Arsenal

- **One library, every machine.** Back your library with a Git repository you own and use it from your laptop, desktop, WSL and native Windows alike. `arsenal pull` merges skill by skill: skills added on different machines are combined automatically, even when each machine built its library before they shared a remote. Only a skill changed differently on both sides needs a decision (`--prefer local` or `--prefer remote`). You never run Git inside the library yourself.
- **Projects get copies, not links.** `arsenal get` puts self-contained skill folders into the project, so collaborators and CI use them without installing Arsenal. Updating your library never silently changes a project's copy.
- **Works across agents.** Skills are plain folders in `.agents/skills` or `.claude/skills`, not tied to one agent's plugin format.
- **Works alongside skill catalogs.** Find skills with [Vercel Skills](https://skills.sh) or any Git repository, then keep the ones you rely on in Arsenal.
- **Careful by default.** Downloaded skills are validated before they reach your library or a project, and their scripts are never run automatically. Publishing always starts with a preview, and nothing is ever force-pushed.

## Run with npx

Install Node.js 22 or newer, then run the latest published release without installing it globally. Keep `@latest`: without it, npx can keep reusing an older copy from its cache.

```sh
npx --yes skill-arsenal@latest --help
```

`npx` may download and execute the CLI, so use it only when you trust the package. The examples intentionally use `npx --yes skill-arsenal@latest` so they use the current published release. You can replace that prefix with `arsenal` if you have installed the CLI separately. The personal library persists between npx invocations in your OS home directory; set `ARSENAL_HOME` to choose another location. Prose and the command table use `arsenal` as shorthand for the CLI subcommands; use the npx prefix shown in examples unless you installed the executable separately.

To prepare a personal Git library, run `arsenal setup --repo <git-url>`. This initializes Git only inside the library directory and configures its `origin` remote. Use `arsenal setup --repo <git-url> -n backup` to add another remote, or `arsenal setup --repo <new-url> --replace-remote` to deliberately change `origin` (combine with `-n backup` to change that remote instead). Names are lowercase slugs. Repeating setup with the same URL is safe; changing a remote without `--replace-remote` reports a conflict. Do not put credentials in the URL.

To see which remotes are configured, run `arsenal remote`. It only reads the library's Git configuration: it contacts no server, creates nothing, and masks credentials in URLs.

Setup does not fetch, clone, commit, or push anything. To review what would be published, run `arsenal push` (or `arsenal push backup` for a named remote). It prints a per-file summary of the staged changes (add `--diff` for the full patch) but **does not commit, upload, or change any library file**. After reviewing every skill and confirming you have permission to share it, run `arsenal push --approve-redistribution` (or `arsenal push backup --approve-redistribution`). This commits only the validated library files and pushes the current branch to that remote without forcing. Ignored skill files, unexpected library files and Git history not previously authored by Arsenal are rejected rather than silently published. A failed upload leaves the local commit available to retry. Publishing an unlicensed or private skill still requires your own redistribution review; this flag is not proof of permission.

On another machine, run `arsenal setup --repo <git-url>` followed by `arsenal pull` (or `arsenal pull backup` for a named remote). Pull restores a fresh library, fast-forwards an up-to-date one, and otherwise merges: skills that exist on only one side, or that only one side changed, are combined automatically, including when two machines each built a library before sharing one remote. If both sides changed the same skill differently, pull changes nothing and names those skills; rerun with `--prefer local` to keep this machine's versions or `--prefer remote` to take the remote's. Kept local work is not uploaded until you run `arsenal push`, whose preview compares against the remote, so you review exactly what will be published. Pull validates a staged copy before replacement, preserves other local Git refs and machine-local configuration, and never changes project copies. Skills edited inside the library without `arsenal install`, invalid remote files, or an interrupted transaction fail with an actionable error. Recoverable backups are kept outside the library; review any reported quarantine before deleting it. Very large repositories are rejected rather than checked out. You never need to run Git inside the Arsenal home.

## Example workflow: build a reusable skill shelf

If you use the same 10–20 (or more) skills across projects, keep them once in Arsenal's personal library. Pick only the ones each project needs instead of copying directories or reinstalling the whole collection every time. There are two ways to stock that shelf:

1. **Already using [Vercel Skills](https://skills.sh)?** Keep using it to discover and add skills to a project. From a project where you've already added skills under `.agents/skills` or `.claude/skills`, import those project copies into Arsenal in one go:

   ```sh
   npx --yes skill-arsenal@latest install --all
   npx --yes skill-arsenal@latest list
   ```

   Arsenal copies the skills into your personal library; it does not remove or change Vercel's project copies. `--all` scans those two project skill directories only. If the same skill ID appears in both, import one copy explicitly instead; if a global copy differs, review it before using `--replace`.

2. **Browsing skills.sh for new skills?** Install a skill directly into Arsenal by its catalog ID, without first adding it to a project:

   ```sh
   npx --yes skill-arsenal@latest install find-skills
   # Repeat for other skill IDs you choose on skills.sh.
   npx --yes skill-arsenal@latest list
   ```

   A bare ID installs the skills.sh entry with exactly that name. If different repositories publish skills with that name, Arsenal does not guess: it lists them and exits with a conflict, and you install the one you trust by its Git URL and `--skill <id>`. Catalog lookup needs a network connection, but skills already in your library can be used offline.

**In the next project**, copy only what is relevant, or install Skill Finder so your agent can consult the library as it works:

```sh
npx --yes skill-arsenal@latest get find-skills
npx --yes skill-arsenal@latest init
```

`get` makes a self-contained project copy; `init` adds Finder for later tasks, not all 20 skills. Review and commit any project skills you want teammates to share. Global library changes never silently update those project copies.

**GitHub backup is optional.** The library works locally without an account or remote. To carry it to another machine, create a personal Git repository you control, then configure and explicitly publish it after reviewing what you have the right to redistribute:

```sh
npx --yes skill-arsenal@latest setup --repo git@github.com:you/my-skills.git
npx --yes skill-arsenal@latest push                         # Preview only
npx --yes skill-arsenal@latest push --approve-redistribution # Commit and upload after review
```

On the other machine, run `setup --repo <same-git-url>` and `pull`. Neither publishing nor pulling changes your application projects.

## Add a skill to your library

A bare name is looked up in the [skills.sh](https://skills.sh) catalog and cloned from GitHub when exactly one repository publishes a skill with that name. When several do, Arsenal lists them and exits with a conflict (exit 4) instead of picking one; choose a repository and install it by URL:

```sh
npx --yes skill-arsenal@latest install find-skills
# If several repositories publish find-skills, pick one from the list Arsenal prints:
npx --yes skill-arsenal@latest install https://github.com/vercel-labs/skills --skill find-skills
```

A folder that already contains `SKILL.md` is copied from disk. The path may be a symlink to a skill directory (for example a project skill installed by `npx skills`); Arsenal follows that link and copies regular file bytes into the library without storing symlinks. When a nearby `skills-lock.json` or `.skill-lock.json` lists the skill, the library lock records the Git provenance from that entry; otherwise the source stays `local`. For a bare name, Arsenal checks `./skills/<name>`, `./<name>`, and the project's agent skill folders (such as `.agents/skills/<name>` or `.claude/skills/<name>`, where `npx skills` installs) before it calls the catalog, so a skill you already have is adopted with any edits you made. If two agent folders hold different copies, pass the folder path to choose one:

```sh
npx --yes skill-arsenal@latest install ./path/to/skill
```

To copy **all project skills** into the personal library, run this from the project (or pass `--project-dir`):

```sh
npx --yes skill-arsenal@latest install --all
```

This scans `.agents/skills` and `.claude/skills`, not the rest of the repository. It accepts direct skill-directory symlinks, validates all discovered skills before copying, and rejects duplicate IDs. Existing global skills with different content are left alone unless you explicitly pass `--replace`. Repeating the command is safe; unchanged skills are reported as such. This does not modify project copies or push the library to Git. Use `--json --non-interactive` for automation; `--all` cannot be combined with a source, `--skill`, or `--ref`.

A Git repository can be a URL or a `host/owner/repo` shorthand. A `file://` URL is cloned like any other, but is recorded as a local copy, because that path only exists on your machine; installing the skill again from an https or ssh URL records that URL instead. Pass `--skill` when the repository contains more than one skill, and `--ref` for a branch or tag:

```sh
npx --yes skill-arsenal@latest install https://github.com/example/skills.git --skill flutter
npx --yes skill-arsenal@latest install git@github.com:example/skills.git --ref main
```

Installed skills live in `~/.arsenal/library/skills/<id>/`. `~/.arsenal/library/registry.json` is the catalog of that library. Each skill's name and description are the name and description written in its `SKILL.md`, and the catalog path is `skills/<id>` inside the same library. `arsenal list --json` prints that same description.

```sh
npx --yes skill-arsenal@latest list
npx --yes skill-arsenal@latest search sveltekit
```

## Use a skill in a project

`arsenal get` copies a library skill into the current project. It does not download anything, and it does not change a project copy that already differs.

```sh
npx --yes skill-arsenal@latest get sveltekit
```

With no `--agent`, Arsenal uses the coding agent indicated by the environment, or by a single project marker such as `.cursor`, `.claude`, `.codex`, or `.pi`. Otherwise the skill is placed in `.agents/skills/<id>`, which Cursor, Codex, Pi, and many other agents already read. Claude Code uses `.claude/skills/<id>`. Pass `--agent` when you want a specific target. Once a project has copies, `status`, `update`, `remove`, and `list --project` act on every agent recorded in `arsenal.lock.json` unless you pass `--agent`, so adding a copy for another agent never hides the existing ones:

```sh
npx --yes skill-arsenal@latest get sveltekit --agent claude-code
```

`init` installs Skill Finder, a small project skill that tells an agent how to search your library and copy only the skills it needs. It also creates or appends a marked block in the project root `AGENTS.md` (between `<!-- skill-arsenal:start -->` and `<!-- skill-arsenal:end -->`). Existing text outside that block is left unchanged. If the block was edited, pass `init --replace` to refresh only that region.

```sh
npx --yes skill-arsenal@latest init
```

By default, Finder and the `AGENTS.md` block use **`npx --yes skill-arsenal@latest`**, so agents always run the newest published CLI; newer releases keep the commands they use working. They tell the agent to list the personal registry, read each skill description, and pull in a listed skill when the task needs it. If that command fails, the agent continues with skills already in the project. For an existing executable only, use `init --runner local`; Finder and the `AGENTS.md` block then both call `arsenal` and never npx. A release may improve the Finder or `AGENTS.md` block text. Projects keep the text they were initialized with, and it keeps working; re-running `init` then reports a conflict, because Arsenal cannot tell an older text from your own edits. To adopt the newer text, review your copy and run `init --replace` for all previously initialized agent targets. Switching runner, or migrating a project initialized before Finder used `@latest`, requires `init --replace` and selecting all previously initialized agent targets; local edits are never overwritten without `--replace`.

Commit the copied skill files with the rest of the project. Updating or removing the global library does not change those files.

## Keep copies in step

`arsenal status` compares the project copy with the lockfile and the global library. A skill is current, outdated, modified, missing, or unmanaged.

```sh
npx --yes skill-arsenal@latest status
```

`arsenal update` refreshes outdated project copies from the library. A skill you edited stays as it is. Name that skill and pass `--replace` when you mean to overwrite the edits:

```sh
npx --yes skill-arsenal@latest update
npx --yes skill-arsenal@latest update sveltekit --replace
```

`arsenal remove` deletes one managed project skill. `arsenal uninstall` deletes the global copy and leaves the project copy in place. Both keep a locally edited project skill unless you pass `--replace` to `remove`.

```sh
npx --yes skill-arsenal@latest remove sveltekit
npx --yes skill-arsenal@latest uninstall sveltekit
```

## Everyday commands

| Command                                                         | What it does                                              |
| --------------------------------------------------------------- | --------------------------------------------------------- |
| `arsenal setup [--repo <url>] [-n <remote>] [--replace-remote]` | Create local storage or configure a named Git remote      |
| `arsenal remote`                                                | Show the library's configured Git remotes                 |
| `arsenal push [remote] [--diff] [--approve-redistribution]`     | Preview or publish the personal library (default: origin) |
| `arsenal pull [remote] [--prefer local\|remote]`                | Restore, update, or merge from a remote (default: origin) |
| `arsenal install <source>`                                      | Add a skill to the global library                         |
| `arsenal install --all`                                         | Import all project skills into the global library         |
| `arsenal list`                                                  | List library skills and their descriptions                |
| `arsenal list --project`                                        | List skills in the current project                        |
| `arsenal search <query>`                                        | Search the library by name, tag, and description          |
| `arsenal get <name>`                                            | Copy a library skill into the project                     |
| `arsenal init [--runner npx\|local]`                            | Install Skill Finder into the project                     |
| `arsenal status`                                                | Show whether project skills match the library             |
| `arsenal update [name]`                                         | Refresh clean project copies from the library             |
| `arsenal remove <name>`                                         | Remove a managed project skill                            |
| `arsenal uninstall <name>`                                      | Remove a skill from the global library                    |

Flags you will use often:

- `--json` prints one JSON object on stdout. Messages go to stderr.
- `--replace` overwrites a skill whose content differs, including a project copy with local edits.
- `--project-dir <path>` chooses the project. The default is the Git root, or the current directory.
- `--agent <id>` chooses where a project skill is written. Repeat it to write more than one copy.
- `--non-interactive` fails instead of waiting for input.

## Work on Arsenal

This repository uses pnpm. From a checkout:

```sh
pnpm install
pnpm check
pnpm dev -- --help
```

`pnpm build` writes `dist/cli.js`. To test the **packed** CLI rather than the checkout, run `pnpm build` followed by `pnpm exec node tests/e2e/packed-smoke.mjs`. The smoke test installs a local archive in an isolated pnpm consumer, invokes it through npx from an isolated npm cache, copies a local skill into a Git project, and checks its collaborator clone. CI runs these checks on native Linux, macOS, and Windows; it does not exercise WSL or verify agent behavior. Product design notes are in [project.md](project.md).

## Release (maintainers)

From a clean `main` checkout with an `origin` remote, run `pnpm release -- patch` (or `minor` / `major`). The script checks that `origin/main` is not ahead, runs `pnpm check` and `pnpm build`, bumps `package.json` via `pnpm version`, commits the version, creates an annotated `v<version>` tag, then atomically pushes **both** `main` and the tag to `origin`. It refuses dirty trees, diverged branches, and existing tags. The push triggers the CI npm publish workflow once the Linux and Windows checks pass for the new commit; macOS runs the same checks alongside but does not hold up publishing, so check its result after a release. The script does not publish from your machine. Make sure you intend to publish before running it. If a step fails after the version bump, inspect the local commit, tag, and working tree before retrying; the script does not roll back or force-push.

## License

[MIT](LICENSE) © 2026 Omar Mohammed.
