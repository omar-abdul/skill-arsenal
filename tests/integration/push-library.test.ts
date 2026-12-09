import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-push-"));
  directories.push(directory);
  return directory;
}
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec("git", args, { cwd });
  return stdout.toString().trim();
}
function capture(home: string): { runtime: Runtime; io: { out: string; err: string } } {
  const io = { out: "", err: "" };
  return {
    runtime: {
      cwd: home,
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
async function bareRemote(): Promise<{ directory: string; url: string }> {
  const directory = path.join(await tempDir(), "remote with spaces.git");
  await git(path.dirname(directory), "init", "--bare", "-b", "main", directory);
  return { directory, url: pathToFileURL(directory).href };
}
async function configureIdentity(home: string): Promise<void> {
  const library = path.join(home, "library");
  await git(library, "config", "user.name", "Arsenal Test");
  await git(library, "config", "user.email", "test@example.com");
}
async function createSkill(root: string): Promise<string> {
  const source = path.join(root, "demo skill");
  await mkdir(source);
  await writeFile(
    path.join(source, "SKILL.md"),
    "---\nname: demo\ndescription: Demo guidance\n---\n\n# Demo\n",
  );
  await mkdir(path.join(source, "references"));
  await writeFile(path.join(source, "references", "guide.md"), "guidance\n");
  return source;
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("personal library push", () => {
  it("previews without committing, then pushes only reviewed library files to origin", async () => {
    const home = path.join(await tempDir(), "personal home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    const source = await createSkill(await tempDir());
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json", "--non-interactive"], runtime)).toBe(
      ExitCode.success,
    );
    const preview = JSON.parse(io.out) as {
      data: { status: string; changes: string[]; diff: string };
    };
    expect(preview.data).toMatchObject({ status: "preview" });
    expect(preview.data.changes).toContain("skills/demo/SKILL.md");
    expect(preview.data.diff).toContain("skills/demo/SKILL.md");
    expect(preview.data.diff).not.toContain("Demo guidance");
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--diff", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const full = JSON.parse(io.out) as { data: { status: string; diff: string } };
    expect(full.data).toMatchObject({ status: "preview" });
    expect(full.data.diff).toContain("Demo guidance");
    expect(await git(path.join(home, "library"), "diff", "--cached", "--name-only")).toBe("");
    expect(await git(path.join(home, "library"), "ls-files")).toBe("");
    await expect(git(remote.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { status: "pushed", remote: "origin" },
    });
    const revision = await git(remote.directory, "rev-parse", "refs/heads/main");
    expect(revision).toMatch(/^[a-f0-9]{40}$/);
    const files = (await git(remote.directory, "ls-tree", "-r", "--name-only", "main")).split("\n");
    expect(files).toEqual(
      expect.arrayContaining([
        ".gitignore",
        "registry.json",
        "library.lock.json",
        "sources.json",
        "skills/demo/SKILL.md",
        "skills/demo/references/guide.md",
      ]),
    );
    expect(files).not.toContain("config.json");
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ ok: true, data: { changes: [], revision } });
  });

  it("previews and publishes a library larger than Git's default 1 MiB output cap", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    const source = await createSkill(await tempDir());
    // Several text references whose combined patch exceeds 1 MiB, as in a first push.
    for (let index = 0; index < 4; index += 1) {
      await writeFile(
        path.join(source, "references", `large-${index}.md`),
        `${"guidance line for a large skill reference\n".repeat(9000)}`,
      );
    }
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.success);
    const preview = JSON.parse(io.out) as { data: { changes: string[]; diff: string } };
    expect(preview.data.changes).toContain("skills/demo/references/large-3.md");
    expect(preview.data.diff).toContain("large-3.md");
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--diff", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect((JSON.parse(io.out) as { data: { diff: string } }).data.diff.length).toBeGreaterThan(
      1024 * 1024,
    );
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ ok: true, data: { status: "pushed" } });
    expect(await git(remote.directory, "rev-parse", "refs/heads/main")).toMatch(/^[a-f0-9]{40}$/);
  });

  it("previews without rewriting registry.json, then regenerates it on publish", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    const source = await createSkill(await tempDir());
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const registryPath = path.join(home, "library", "registry.json");
    const current = await readFile(registryPath, "utf8");
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { catalogCurrent: true } });

    const stale = `${JSON.stringify({ schemaVersion: 1, name: "personal", skills: [] }, null, 2)}\n`;
    await writeFile(registryPath, stale);
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({
      data: { status: "preview", catalogCurrent: false },
    });
    expect(await readFile(registryPath, "utf8")).toBe(stale);

    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(await readFile(registryPath, "utf8")).toBe(current);
    expect(await git(remote.directory, "show", "main:registry.json")).toBe(current.trim());
  });

  it("selects a named remote explicitly and never pushes it to origin", async () => {
    const home = path.join(await tempDir(), "home");
    const origin = await bareRemote();
    const backup = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", origin.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", backup.url, "-n", "backup", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    await configureIdentity(home);
    expect(
      await run(
        ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    io.out = "";
    expect(
      await run(
        ["node", "arsenal", "push", "backup", "--approve-redistribution", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { remote: "backup", status: "pushed" } });
    expect(await git(backup.directory, "show", "main:skills/demo/SKILL.md")).toContain(
      "Demo guidance",
    );
    await expect(git(origin.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
  });

  it("publishes the exact CRLF skill bytes even if user Git config normalizes text", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime } = capture(home);
    const source = await createSkill(await tempDir());
    const content = "---\r\nname: demo\r\ndescription: Demo guidance\r\n---\r\n\r\n# Demo\r\n";
    await writeFile(path.join(source, "SKILL.md"), content);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    await git(path.join(home, "library"), "config", "core.autocrlf", "true");
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    const { stdout } = await exec("git", ["show", "main:skills/demo/SKILL.md"], {
      cwd: remote.directory,
    });
    expect(Buffer.from(stdout)).toEqual(Buffer.from(content));
  });

  it("rejects drift, extra files, and staged changes before publishing", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(
        ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const library = path.join(home, "library");
    const skillPath = path.join(library, "skills", "demo", "SKILL.md");
    const original = await readFile(skillPath, "utf8");
    await writeFile(skillPath, `${original}changed\n`);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    await writeFile(skillPath, original);
    await writeFile(path.join(library, "secret.txt"), "do not upload\n");
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.rejected);
    await rm(path.join(library, "secret.txt"));
    await git(library, "add", "library.lock.json");
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(await git(library, "diff", "--cached", "--name-only")).toBe("library.lock.json");
    await expect(git(remote.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
  });

  it("rejects URL rewrites and ignored skill content before uploading", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const other = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    expect(
      await run(
        ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    const library = path.join(home, "library");
    await git(library, "config", `url.${other.url}.pushInsteadOf`, remote.url);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    await expect(git(other.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
    await git(library, "config", "--unset", `url.${other.url}.pushInsteadOf`);
    await writeFile(path.join(library, ".gitignore"), "skills/demo/references/guide.md\n");
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    expect(await git(library, "diff", "--cached", "--name-only")).toBe("");
    await expect(git(remote.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
  });

  it("rejects nonportable source definitions and local Git attributes", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const library = path.join(home, "library");
    await writeFile(
      path.join(library, "sources.json"),
      JSON.stringify({
        schemaVersion: 1,
        sources: [{ id: "personal", url: remote.url, ref: "main" }],
      }),
    );
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.rejected);
    await writeFile(path.join(library, "sources.json"), '{"schemaVersion":1,"sources":[]}\n');
    await writeFile(path.join(library, ".git", "info", "attributes"), "*.md filter=external\n");
    io.out = "";
    expect(await run(["node", "arsenal", "push", "--json"], runtime)).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    await expect(git(remote.directory, "rev-parse", "main")).rejects.toThrow();
  });

  it("rejects unapproved existing history instead of exporting old commits", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    const library = path.join(home, "library");
    await writeFile(path.join(library, "old-secret.txt"), "historical secret\n");
    await git(library, "add", "old-secret.txt");
    await git(library, "commit", "-m", "not an Arsenal sync");
    await rm(path.join(library, "old-secret.txt"));
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    await expect(git(remote.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
  });

  it("refuses a divergent remote without force-pushing or losing the local commit", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    const source = await createSkill(await tempDir());
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    await configureIdentity(home);
    expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    const other = path.join(await tempDir(), "other");
    await git(path.dirname(other), "clone", remote.directory, other);
    await git(other, "config", "user.name", "Other User");
    await git(other, "config", "user.email", "other@example.com");
    await writeFile(path.join(other, "sources.json"), '{"schemaVersion":1,"sources":[]}\n');
    await git(other, "add", "sources.json");
    // Change another tracked file so this is a genuinely different remote commit.
    await writeFile(path.join(other, ".gitignore"), "# remote change\n");
    await git(other, "add", ".gitignore");
    await git(other, "commit", "-m", "remote edit");
    await git(other, "push", "origin", "main");
    const remoteRevision = await git(remote.directory, "rev-parse", "main");
    await writeFile(path.join(source, "references", "guide.md"), "new guidance\n");
    io.out = "";
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.conflict);
    expect(await git(remote.directory, "rev-parse", "main")).toBe(remoteRevision);
    const localRevision = await git(path.join(home, "library"), "rev-parse", "HEAD");
    expect(localRevision).not.toBe(remoteRevision);
    expect(await git(path.join(home, "library"), "status", "--porcelain")).toBe("");
  });

  it.skipIf(process.platform === "win32")(
    "disables local Git hooks during commit and push",
    async () => {
      const home = path.join(await tempDir(), "home");
      const remote = await bareRemote();
      const { runtime } = capture(home);
      expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
        ExitCode.success,
      );
      await configureIdentity(home);
      expect(
        await run(
          ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
          runtime,
        ),
      ).toBe(ExitCode.success);
      const library = path.join(home, "library");
      const marker = path.join(home, "hook-ran");
      for (const hook of ["pre-commit", "pre-push"]) {
        const hookPath = path.join(library, ".git", "hooks", hook);
        await writeFile(hookPath, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`);
        await chmod(hookPath, 0o755);
      }
      expect(
        await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
      ).toBe(ExitCode.success);
      await expect(readFile(marker)).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it("unstages files if Git cannot make the local commit", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const library = path.join(home, "library");
    await git(library, "config", "user.name", "");
    await git(library, "config", "user.email", "");
    expect(
      await run(
        ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).not.toBe(ExitCode.success);
    expect(await git(library, "diff", "--cached", "--name-only")).toBe("");
    await expect(git(remote.directory, "rev-parse", "main")).rejects.toThrow();
    await configureIdentity(home);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
  });

  it("keeps the local commit if the remote cannot be reached, allowing a retry", async () => {
    const home = path.join(await tempDir(), "home");
    const remote = await bareRemote();
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(
        ["node", "arsenal", "install", await createSkill(await tempDir()), "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    await configureIdentity(home);
    const backupPath = `${remote.directory}-missing`;
    const fs = await import("node:fs/promises");
    await fs.rename(remote.directory, backupPath);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.network);
    const revision = await git(path.join(home, "library"), "rev-parse", "HEAD");
    expect(revision).toMatch(/^[a-f0-9]{40}$/);
    await fs.rename(backupPath, remote.directory);
    io.out = "";
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
    ).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { changes: [], revision } });
    expect(await git(remote.directory, "rev-parse", "refs/heads/main")).toBe(revision);
  });
});
