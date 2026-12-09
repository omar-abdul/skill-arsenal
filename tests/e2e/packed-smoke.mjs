// Exercise the published archive, not a checkout's source or dist directory.
// Run after `pnpm build` with: pnpm exec node tests/e2e/packed-smoke.mjs
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const repository = process.cwd();
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error("Run this smoke test via `pnpm exec node tests/e2e/packed-smoke.mjs`.");
// npm's Windows .cmd shim routes Unicode arguments through cmd.exe. Invoke the
// underlying npx CLI with Node so this portability test reaches npx unchanged.
const npxExecutable =
  process.platform === "win32"
    ? path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js")
    : "npx";

async function command(executable, args, options = {}) {
  try {
    return await exec(executable, args, {
      ...options,
      timeout: 120_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${path.basename(executable)} ${args.slice(0, 3).join(" ")} failed: ${detail}`,
      {
        cause: error,
      },
    );
  }
}

async function runExecutable(executable, args, options = {}) {
  if (/\.cmd$/i.test(executable)) {
    // Windows package-manager shims are cmd scripts, which execFile cannot launch directly.
    const quoted = [executable, ...args].map((arg) => `"${arg.replaceAll('"', '""')}"`).join(" ");
    return command(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${quoted}"`], options);
  }
  return /\.[cm]?js$/i.test(executable)
    ? command(process.execPath, [executable, ...args], options)
    : command(executable, args, options);
}

function runPnpm(args, options = {}) {
  return runExecutable(pnpm, args, options);
}

const workspace = await mkdtemp(path.join(tmpdir(), "arsenal package smoke-"));
try {
  const archive = path.join(workspace, "skill-arsenal.tgz");
  const consumer = path.join(workspace, "consumer with spaces 漢字");
  const home = path.join(workspace, "personal library 漢字");
  const project = path.join(workspace, "application with spaces 漢字");
  const clone = path.join(workspace, "collaborator copy");
  const source = path.join(workspace, "local source 漢字");
  await runPnpm(["pack", "--out", archive], { cwd: repository });
  await mkdir(consumer, { recursive: true });
  await writeFile(
    path.join(consumer, "package.json"),
    JSON.stringify({ name: "arsenal-packed-smoke", version: "1.0.0", private: true }),
  );
  await runPnpm(["--dir", consumer, "add", "--ignore-scripts", archive]);
  const installed = path.join(consumer, "node_modules", "skill-arsenal");
  const manifest = JSON.parse(await readFile(path.join(installed, "package.json"), "utf8"));
  assert.equal(manifest.bin.arsenal, "dist/cli.js");
  await access(path.join(installed, "dist", "cli.js"));
  await assert.rejects(access(path.join(installed, "src", "cli.ts")), { code: "ENOENT" });
  // Drop the variables Arsenal uses to detect a coding agent, so running this test inside an
  // agent session still exercises the default .agents/skills target.
  const agentVariable = /^(AI_AGENT|CLAUDECODE|CLAUDE_CODE|CURSOR_|CODEX_)/;
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !agentVariable.test(key))),
    ARSENAL_HOME: home,
  };
  async function arsenal(args) {
    const { stdout, stderr } = await runPnpm(["--dir", consumer, "exec", "arsenal", ...args], {
      env,
    });
    if (args.includes("--json")) {
      assert.equal(stderr, "", `CLI diagnostics: ${stderr}`);
      const result = JSON.parse(stdout);
      assert.equal(result.ok, true, `CLI failed: ${stdout}`);
      return result;
    }
    return stdout.trim();
  }
  assert.equal(await arsenal(["--version"]), manifest.version);
  await mkdir(source, { recursive: true });
  await mkdir(path.join(source, "references"));
  await writeFile(
    path.join(source, "SKILL.md"),
    "---\nname: portable-skill\ndescription: Packed archive portability smoke test\n---\n\n# Portable skill\n",
  );
  await writeFile(path.join(source, "references", "notes.md"), "use local guidance\n");
  await mkdir(project, { recursive: true });
  await command("git", ["-C", project, "init", "--quiet"]);
  await arsenal(["setup", "--json"]);
  await arsenal(["install", source, "--json"]);
  await arsenal(["get", "portable-skill", "--project-dir", project, "--json"]);
  // npx downloads the same local archive into an isolated npm cache, without publishing it.
  const npxEnv = { ...env, npm_config_cache: path.join(workspace, "npm cache") };
  async function npxArsenal(args) {
    const { stdout } = await runExecutable(
      npxExecutable,
      ["--yes", "--package", archive, "--", "arsenal", ...args],
      { cwd: project, env: npxEnv },
    );
    const result = JSON.parse(stdout);
    assert.equal(result.ok, true, `npx CLI failed: ${stdout}`);
    return result;
  }
  await npxArsenal(["init", "--project-dir", project, "--json"]);
  const npxList = await npxArsenal(["list", "--project-dir", project, "--json"]);
  assert.equal(npxList.data.skills[0].id, "portable-skill");
  const finder = await readFile(
    path.join(project, ".agents", "skills", "skill-finder", "SKILL.md"),
    "utf8",
  );
  assert.ok(finder.includes("npx --yes skill-arsenal@latest "));
  const skillPath = path.join(".agents", "skills", "portable-skill");
  assert.match(await readFile(path.join(project, skillPath, "SKILL.md"), "utf8"), /Packed archive/);
  assert.match(
    await readFile(path.join(project, skillPath, "references", "notes.md"), "utf8"),
    /local guidance/,
  );
  await command("git", ["-C", project, "add", "--all"]);
  await command("git", [
    "-C",
    project,
    "-c",
    "user.name=Smoke Test",
    "-c",
    "user.email=smoke@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "Share project skills",
  ]);
  await command("git", ["clone", "--quiet", "--", project, clone]);
  // The clone is read directly; no CLI or global library is used by the collaborator.
  const clonedSkill = await readFile(path.join(clone, skillPath, "SKILL.md"), "utf8");
  const originalSkill = await readFile(path.join(project, skillPath, "SKILL.md"), "utf8");
  // Git for Windows can check out the same text with CRLF rather than LF.
  assert.equal(clonedSkill.replaceAll("\r\n", "\n"), originalSkill.replaceAll("\r\n", "\n"));
  await access(path.join(clone, skillPath, "references", "notes.md"));
  await access(path.join(clone, ".agents", "skills", "skill-finder", "SKILL.md"));
  await access(path.join(clone, "arsenal.lock.json"));
  process.stdout.write(`Packed CLI smoke test passed on ${process.platform}.\n`);
} finally {
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
