# Skill Arsenal

Local-first skill manager for AI coding agents. The executable is `arsenal`.

Product behavior is specified in [`project.md`](project.md). The CLI can set up a local library, import a skill from a directory or Git repository, search it, and copy it into a project. Library sync with push and pull is still open.

## Commands implemented

Local files and Git clones. Push and pull are not implemented.

```sh
arsenal setup --agent pi
arsenal install find-skills
arsenal install ./path/to/skill
arsenal install https://github.com/example/skills.git --skill flutter
arsenal install git@github.com:example/skills.git --ref main
arsenal list
arsenal search frontend
arsenal get sveltekit --agent pi
arsenal init --agent pi
```

A name that is already a folder at `./skills/<name>` or `./<name>` is installed from that folder, with no catalog request. Otherwise Arsenal searches the Vercel skills catalog at [skills.sh](https://skills.sh) and clones the most-installed GitHub match. `setup` is optional: the first library command creates `~/.arsenal`. Pi is the assumed agent until you pass `--agent`.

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
