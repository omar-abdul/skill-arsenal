# Skill Arsenal

Local-first skill manager for AI coding agents. The executable is `arsenal`.

Product behavior is specified in [`project.md`](project.md). The CLI can set up a local library, import a skill directory, search it, and copy skills into a project. Remote Git acquisition and library sync are still open.

## Commands implemented

Local library only. Git install, push, and pull are not implemented.

```sh
arsenal setup --agent pi
arsenal install ./path/to/skill
arsenal list
arsenal search frontend
arsenal get sveltekit --agent pi
arsenal init --agent pi
```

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
