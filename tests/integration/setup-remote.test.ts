import { execFile } from "node:child_process";
import {
  access,
  mkdir,
  realpath,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { run } from "../../src/run.js";
import type { Runtime } from "../../src/runtime.js";

const exec = promisify(execFile);
const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-remote-"));
  directories.push(directory);
  return directory;
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec("git", args, { cwd });
  return stdout.toString().trim();
}

function capture(
  home: string,
  cwd: string,
): {
  runtime: Runtime;
  io: { out: string; err: string };
} {
  const io = { out: "", err: "" };
  return {
    runtime: {
      cwd,
      env: { ARSENAL_HOME: home },
      stdout: (text) => {
        io.out += text;
      },
      stderr: (text) => {
        io.err += text;
      },
    },
    io,
  };
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("personal library remote setup", () => {
  it("configures a remote without fetching, keeps library data, and is idempotent", async () => {
    const workspace = await tempDir();
    const home = path.join(workspace, "personal home");
    const project = await tempDir();
    const source = path.join(workspace, "skill with spaces");
    await mkdir(source);
    await writeFile(
      path.join(source, "SKILL.md"),
      "---\nname: demo\ndescription: Local demo\n---\n\n# Demo\n",
    );
    const { runtime, io } = capture(home, project);
    const remote = pathToFileURL(path.join(workspace, "not-created.git")).href;

    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(0);
    const before = await readFile(path.join(home, "library", "library.lock.json"), "utf8");
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", remote, "--json", "--non-interactive"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { created: false, remoteConfigured: true },
    });
    expect(io.err).toBe("");
    const library = path.join(home, "library");
    expect(await git(library, "remote", "get-url", "origin")).toBe(remote);
    expect(await realpath(await git(library, "rev-parse", "--show-toplevel"))).toBe(
      await realpath(library),
    );
    expect(await readFile(path.join(home, "library", "library.lock.json"), "utf8")).toBe(before);
    expect(
      await readFile(path.join(home, "library", "skills", "demo", "SKILL.md"), "utf8"),
    ).toContain("Local demo");
    await expect(access(path.join(workspace, "not-created.git"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    io.out = "";
    expect(await run(["node", "arsenal", "setup", "--repo", remote, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { created: false, remoteConfigured: false },
    });
    expect(await git(path.join(home, "library"), "remote")).toBe("origin");
  });

  it("refuses to replace an existing remote, without exposing its URL or changing the library", async () => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    const original = "https://user:secret@example.com/private.git";
    expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
    await git(path.join(home, "library"), "init", "-b", "main");
    await git(path.join(home, "library"), "remote", "add", "origin", original);
    const before = await readFile(path.join(home, "library", "library.lock.json"), "utf8");
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", "https://example.com/other.git", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(io.out).not.toContain("secret");
    expect(io.err).not.toContain("secret");
    expect(await git(path.join(home, "library"), "remote", "get-url", "origin")).toBe(original);
    expect(await readFile(path.join(home, "library", "library.lock.json"), "utf8")).toBe(before);
  });

  it("adds named remotes and replaces only the explicitly selected remote", async () => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    const origin = "https://example.com/first.git";
    const backup = "https://example.com/backup.git";
    const replacement = "https://example.com/second.git";
    const library = path.join(home, "library");
    expect(await run(["node", "arsenal", "setup", "--repo", origin, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(
      await run(["node", "arsenal", "setup", "--repo", backup, "-n", "backup", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { remote: "backup", remoteConfigured: true, remoteReplaced: false },
    });
    expect(await git(library, "remote", "get-url", "origin")).toBe(origin);
    expect(await git(library, "remote", "get-url", "backup")).toBe(backup);
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", replacement, "-n", "backup", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await git(library, "remote", "get-url", "backup")).toBe(backup);
    io.out = "";
    expect(
      await run(
        [
          "node",
          "arsenal",
          "setup",
          "--repo",
          replacement,
          "-n",
          "backup",
          "--replace-remote",
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { remote: "backup", remoteConfigured: true, remoteReplaced: true },
    });
    expect(await git(library, "remote", "get-url", "origin")).toBe(origin);
    expect(await git(library, "remote", "get-url", "backup")).toBe(replacement);
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", replacement, "--replace-remote", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { remote: "origin", remoteReplaced: true },
    });
    expect(await git(library, "remote", "get-url", "origin")).toBe(replacement);
    expect(await git(library, "remote", "get-url", "backup")).toBe(replacement);
  });

  it.each(["pushurl", "url"])(
    "does not claim to replace a remote with multiple destinations: %s",
    async (field) => {
      const home = path.join(await tempDir(), "arsenal");
      const { runtime, io } = capture(home, await tempDir());
      const oldUrl = "https://example.com/old.git";
      const otherUrl = "https://example.com/other.git";
      expect(await run(["node", "arsenal", "setup", "--repo", oldUrl, "--json"], runtime)).toBe(
        ExitCode.success,
      );
      const library = path.join(home, "library");
      await git(library, "config", "--local", "--add", `remote.origin.${field}`, otherUrl);
      io.out = "";
      expect(
        await run(
          [
            "node",
            "arsenal",
            "setup",
            "--repo",
            "https://example.com/new.git",
            "--replace-remote",
            "--json",
          ],
          runtime,
        ),
      ).toBe(ExitCode.conflict);
      expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
      expect(await git(library, "config", "--local", "--get-all", "remote.origin.url")).toContain(
        oldUrl,
      );
      expect(
        await git(library, "config", "--local", "--get-all", `remote.origin.${field}`),
      ).toContain(otherUrl);
    },
  );

  it.each([
    ["--name", "invalid option"],
    ["-n", "Backup"],
    ["-n", "../origin"],
    ["-n", "-bad"],
  ])("rejects unsafe remote names before setup: %s %s", async (flag, value) => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    expect(
      await run(
        [
          "node",
          "arsenal",
          "setup",
          "--repo",
          "https://example.com/skills.git",
          flag,
          value,
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.invalid);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "invalid_arguments" } });
    await expect(access(path.join(home, "config.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.each([{ args: ["-n", "backup"] }, { args: ["--replace-remote"] }])(
    "requires --repo for remote options: $args",
    async ({ args }) => {
      const home = path.join(await tempDir(), "arsenal");
      const { runtime, io } = capture(home, await tempDir());
      expect(await run(["node", "arsenal", "setup", ...args, "--json"], runtime)).toBe(
        ExitCode.invalid,
      );
      expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "invalid_arguments" } });
      await expect(access(path.join(home, "config.json"))).rejects.toMatchObject({
        code: "ENOENT",
      });
    },
  );

  it("rejects case-colliding names rather than silently adding a second remote", async () => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", "https://example.com/a.git", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const library = path.join(home, "library");
    await git(library, "remote", "add", "Backup", "https://example.com/old.git");
    io.out = "";
    expect(
      await run(
        [
          "node",
          "arsenal",
          "setup",
          "--repo",
          "https://example.com/new.git",
          "--name",
          "backup",
          "--replace-remote",
          "--json",
        ],
        runtime,
      ),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await git(library, "remote", "get-url", "Backup")).toBe("https://example.com/old.git");
  });

  it.each([
    "https://user:token@example.com/private.git",
    "http://example.com/library.git",
    "./local-folder",
  ])("rejects invalid remotes before creating personal storage: %s", async (remote) => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    expect(await run(["node", "arsenal", "setup", "--repo", remote, "--json"], runtime)).toBe(
      ExitCode.rejected,
    );
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    expect(io.out).not.toContain("token");
    await expect(access(path.join(home, "config.json"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it.skipIf(process.platform === "win32")(
    "rejects a linked library root before writing to its target",
    async () => {
      const workspace = await tempDir();
      const home = path.join(workspace, "arsenal");
      const outside = await tempDir();
      await mkdir(home);
      await symlink(outside, path.join(home, "library"), "dir");
      const { runtime, io } = capture(home, await tempDir());
      expect(
        await run(
          ["node", "arsenal", "setup", "--repo", "https://example.com/library.git", "--json"],
          runtime,
        ),
      ).toBe(ExitCode.rejected);
      expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
      expect(await readdir(outside)).toEqual([]);
    },
  );

  it("rejects a Git indirection file rather than configuring a different working tree", async () => {
    const home = path.join(await tempDir(), "arsenal");
    const { runtime, io } = capture(home, await tempDir());
    expect(await run(["node", "arsenal", "setup", "--json"], runtime)).toBe(ExitCode.success);
    await writeFile(path.join(home, "library", ".git"), "gitdir: ../foreign\n");
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", "https://example.com/library.git", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    expect(await readFile(path.join(home, "library", ".git"), "utf8")).toBe("gitdir: ../foreign\n");
  });
});
