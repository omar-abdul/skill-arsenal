# Skill Arsenal

Local-first skill manager for AI coding agents. The executable is `arsenal`.

Product behavior is specified in [`project.md`](project.md). The CLI can set up a local library, import a skill from a directory or Git repository, search it, and copy it into a project. Library sync with push and pull is still open.

## Commands implemented

Local files and Git clones. Push and pull are not implemented.

```sh
arsenal setup
arsenal install find-skills
arsenal install ./path/to/skill
arsenal install https://github.com/example/skills.git --skill flutter
arsenal install git@github.com:example/skills.git --ref main
arsenal list
arsenal search frontend
arsenal get sveltekit
arsenal status
arsenal update
arsenal remove sveltekit
arsenal uninstall sveltekit
arsenal init
arsenal get sveltekit --agent claude-code
```

A name that is already a folder at `./skills/<name>` or `./<name>` is installed from that folder, with no catalog request. Otherwise Arsenal searches the Vercel skills catalog at [skills.sh](https://skills.sh) and clones the most-installed GitHub match. `setup` is optional: the first library command creates `~/.arsenal`. When `--agent` is omitted, Arsenal uses the agent indicated by the environment or by a single project marker. Otherwise skills go in `.agents/skills`, which Cursor, Codex, Pi, and many other agents already read. A Claude Code session, or `--agent claude-code`, uses `.claude/skills`.

`status` reports whether a project copy is current, outdated, modified, missing, or unmanaged. `update` refreshes outdated copies from the global library and leaves local edits in place. `remove` deletes a managed project copy. `uninstall` deletes the global copy only. Pass `--replace` to overwrite or delete a copy that has local edits.

Add `--json` for a single JSON object on stdout. Add `--replace` to overwrite a skill whose content differs. `ARSENAL_HOME` overrides the default `~/.arsenal` directory.

## Development

Requires Node.js 22 or newer and [pnpm](https://pnpm.io/).

```sh
pnpm install
pnpm check
pnpm dev -- --help
pnpm build
```

`pnpm build` writes `dist/cli.js`, which is the `arsenal` bin entry.

## License

[MIT](LICENSE) © 2026 Omar Mohammed.
