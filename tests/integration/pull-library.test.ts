import { execFile } from "node:child_process";
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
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
  const dir = await mkdtemp(path.join(tmpdir(), "arsenal-pull-"));
  directories.push(dir);
  return dir;
}
async function git(cwd: string, ...args: string[]): Promise<string> {
  // Fixtures must use the same byte-preserving Git policy as Arsenal. Otherwise
  // a Windows runner's global core.autocrlf setting can make a stashed library
  // look dirty to Arsenal's explicitly byte-preserving Git commands.
  const { stdout } = await exec("git", ["-c", "core.autocrlf=false", ...args], { cwd });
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
async function bare(): Promise<{ directory: string; url: string }> {
  const directory = path.join(await tempDir(), "remote with spaces.git");
  await git(path.dirname(directory), "init", "--bare", "-b", "main", directory);
  return { directory, url: pathToFileURL(directory).href };
}
async function skill(description: string): Promise<string> {
  const root = path.join(await tempDir(), "demo skill");
  await mkdir(root);
  await writeFile(
    path.join(root, "SKILL.md"),
    `---\nname: demo\ndescription: ${description}\n---\n\n# Demo\n`,
  );
  await mkdir(path.join(root, "references"));
  await writeFile(path.join(root, "references", "guide.md"), "complete guidance\n");
  return root;
}
async function setupAndPush(home: string, url: string, source: string): Promise<Runtime> {
  const { runtime } = capture(home);
  expect(await run(["node", "arsenal", "setup", "--repo", url, "--json"], runtime)).toBe(
    ExitCode.success,
  );
  await git(path.join(home, "library"), "config", "user.name", "Arsenal Test");
  await git(path.join(home, "library"), "config", "user.email", "test@example.com");
  expect(await run(["node", "arsenal", "install", source, "--json"], runtime)).toBe(
    ExitCode.success,
  );
  expect(
    await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], runtime),
  ).toBe(ExitCode.success);
  return runtime;
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("personal library pull", () => {
  it("restores a second machine, fast-forwards, and never changes an existing project copy", async () => {
    const remote = await bare();
    const first = path.join(await tempDir(), "first home");
    const second = path.join(await tempDir(), "second home");
    const source = await skill("Original");
    const writer = await setupAndPush(first, remote.url, source);
    const { runtime, io } = capture(second);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    const beforeConfig = await readFile(path.join(second, "config.json"), "utf8");
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json", "--non-interactive"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({
      ok: true,
      data: { remote: "origin", status: "restored", skills: 1 },
    });
    expect(io.err).toBe("");
    expect(await readFile(path.join(second, "config.json"), "utf8")).toBe(beforeConfig);
    const copy = path.join(second, "project");
    await mkdir(copy);
    io.out = "";
    expect(
      await run(["node", "arsenal", "get", "demo", "--project-dir", copy, "--json"], runtime),
    ).toBe(ExitCode.success);
    const projectSkill = path.join(copy, ".agents", "skills", "demo", "SKILL.md");
    expect(await readFile(projectSkill, "utf8")).toContain("Original");
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { status: "unchanged" } });
    const secondLibrary = path.join(second, "library");
    const previousRevision = await git(secondLibrary, "rev-parse", "HEAD");
    await git(secondLibrary, "config", "user.name", "Reader Test");
    await git(secondLibrary, "config", "user.email", "reader@example.com");
    await git(secondLibrary, "branch", "keep-branch");
    await git(secondLibrary, "tag", "keep-tag");
    await writeFile(path.join(secondLibrary, ".gitignore"), "# saved local note\n");
    await git(secondLibrary, "stash", "push", "-m", "keep-stash");
    await writeFile(
      path.join(source, "SKILL.md"),
      "---\nname: demo\ndescription: New version\n---\n\n# Demo\n",
    );
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], writer)).toBe(
      ExitCode.success,
    );
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], writer),
    ).toBe(ExitCode.success);
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { status: "updated", skills: 1 } });
    expect(
      await readFile(path.join(second, "library", "skills", "demo", "SKILL.md"), "utf8"),
    ).toContain("New version");
    expect(await readFile(projectSkill, "utf8")).toContain("Original");
    expect(await git(secondLibrary, "status", "--porcelain")).toBe("");
    expect(await git(secondLibrary, "rev-parse", "keep-branch")).toBe(previousRevision);
    expect(await git(secondLibrary, "rev-parse", "keep-tag")).toBe(previousRevision);
    expect(await git(secondLibrary, "stash", "list")).toContain("keep-stash");
  });

  it("selects a named remote without contacting origin", async () => {
    const backup = await bare();
    const origin = await bare();
    const first = path.join(await tempDir(), "writer");
    await setupAndPush(first, backup.url, await skill("Backup version"));
    const second = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(second);
    expect(await run(["node", "arsenal", "setup", "--repo", origin.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(
      await run(
        ["node", "arsenal", "setup", "--repo", backup.url, "-n", "backup", "--json"],
        runtime,
      ),
    ).toBe(ExitCode.success);
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "backup", "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(JSON.parse(io.out)).toMatchObject({ data: { remote: "backup", status: "restored" } });
    expect(await git(path.join(second, "library"), "remote", "get-url", "origin")).toBe(origin.url);
    expect(await git(path.join(second, "library"), "remote", "get-url", "backup")).toBe(backup.url);
    await expect(git(origin.directory, "rev-parse", "refs/heads/main")).rejects.toThrow();
  });

  it("refuses dirty and divergent libraries without overwriting either", async () => {
    const remote = await bare();
    const writerHome = path.join(await tempDir(), "writer");
    const source = await skill("Original");
    const writer = await setupAndPush(writerHome, remote.url, source);
    const readerHome = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(readerHome);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.success);
    const localSkill = path.join(readerHome, "library", "skills", "demo", "SKILL.md");
    await writeFile(localSkill, "my local edits\n");
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(await readFile(localSkill, "utf8")).toBe("my local edits\n");
    await writeFile(localSkill, await readFile(path.join(source, "SKILL.md"), "utf8"));
    await writeFile(
      path.join(source, "SKILL.md"),
      "---\nname: demo\ndescription: Remote update\n---\n\n# Demo\n",
    );
    expect(await run(["node", "arsenal", "install", source, "--replace", "--json"], writer)).toBe(
      ExitCode.success,
    );
    expect(
      await run(["node", "arsenal", "push", "--approve-redistribution", "--json"], writer),
    ).toBe(ExitCode.success);
    const library = path.join(readerHome, "library");
    await writeFile(path.join(library, ".gitignore"), "# personal commit\n");
    await git(library, "add", ".gitignore");
    await git(library, "config", "user.name", "Arsenal Test");
    await git(library, "config", "user.email", "test@example.com");
    await git(library, "commit", "-m", "local divergence");
    const localRevision = await git(library, "rev-parse", "HEAD");
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(await git(library, "rev-parse", "HEAD")).toBe(localRevision);
  });

  it("keeps the current library after an unavailable remote or a bad remote skill hash", async () => {
    const remote = await bare();
    const writerHome = path.join(await tempDir(), "writer");
    await setupAndPush(writerHome, remote.url, await skill("Original"));
    const home = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.success);
    const library = path.join(home, "library");
    const revision = await git(library, "rev-parse", "HEAD");
    const unavailable = `${remote.directory}-offline`;
    await rename(remote.directory, unavailable);
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.network);
    expect(await git(library, "rev-parse", "HEAD")).toBe(revision);
    await rename(unavailable, remote.directory);
    const clone = path.join(await tempDir(), "rogue");
    await git(path.dirname(clone), "clone", remote.directory, clone);
    await git(clone, "config", "user.name", "Rogue");
    await git(clone, "config", "user.email", "rogue@example.com");
    await writeFile(
      path.join(clone, "skills", "demo", "SKILL.md"),
      "---\nname: demo\ndescription: Changed without lock\n---\n\n# Demo\n",
    );
    await git(clone, "add", ".");
    await git(clone, "commit", "-m", "bad skill hash");
    await git(clone, "push", "origin", "main");
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).not.toBe(ExitCode.success);
    expect(await git(library, "rev-parse", "HEAD")).toBe(revision);
    expect(await readFile(path.join(library, "skills", "demo", "SKILL.md"), "utf8")).toContain(
      "Original",
    );
  });

  it("rejects a malformed remote catalog before exposing or replacing it", async () => {
    const remote = await bare();
    const writerHome = path.join(await tempDir(), "writer");
    await setupAndPush(writerHome, remote.url, await skill("Original"));
    const clone = path.join(await tempDir(), "rogue");
    await git(path.dirname(clone), "clone", remote.directory, clone);
    await git(clone, "config", "user.name", "Rogue");
    await git(clone, "config", "user.email", "rogue@example.com");
    await writeFile(
      path.join(clone, "registry.json"),
      '{"schemaVersion":1,"name":"wrong","skills":[]}\n',
    );
    await git(clone, "add", "registry.json");
    await git(clone, "commit", "-m", "bad catalog");
    await git(clone, "push", "origin", "main");
    const home = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    await expect(access(path.join(home, "library", "skills", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await git(path.join(home, "library"), "remote", "get-url", "origin")).toBe(remote.url);
  });

  it("refuses nonempty unpublished libraries and leaves them unchanged", async () => {
    const remote = await bare();
    await setupAndPush(path.join(await tempDir(), "writer"), remote.url, await skill("Remote"));
    const home = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(home);
    const localSource = await skill("Local");
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    expect(await run(["node", "arsenal", "install", localSource, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(
      await readFile(path.join(home, "library", "skills", "demo", "SKILL.md"), "utf8"),
    ).toContain("Local");
  });

  it("rejects attribute files before checking out a remote tree", async () => {
    const remote = await bare();
    await setupAndPush(path.join(await tempDir(), "writer"), remote.url, await skill("Original"));
    const clone = path.join(await tempDir(), "rogue");
    await git(path.dirname(clone), "clone", remote.directory, clone);
    await git(clone, "config", "user.name", "Rogue");
    await git(clone, "config", "user.email", "rogue@example.com");
    await writeFile(path.join(clone, "skills", "demo", ".GITATTRIBUTES"), "*.md filter=evil\n");
    await git(clone, "add", ".");
    await git(clone, "commit", "-m", "attribute injection");
    await git(clone, "push", "origin", "main");
    const home = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.rejected);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "rejected" } });
    await expect(access(path.join(home, "library", "skills", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("finishes backup cleanup after an interrupted committed swap", async () => {
    const remote = await bare();
    const home = path.join(await tempDir(), "home");
    const { runtime, io } = capture(home);
    await setupAndPush(home, remote.url, await skill("Original"));
    const library = path.join(home, "library");
    const backup = path.join(home, "tmp", "pull-library-previous");
    await cp(library, backup, { recursive: true });
    await writeFile(
      path.join(home, "tmp", "pull-pending.json"),
      '{"schemaVersion":1,"phase":"published"}\n',
    );
    io.out = "";
    expect(await run(["node", "arsenal", "list", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { skills: [{ id: "demo" }] } });
    await expect(access(backup)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(access(path.join(home, "tmp", "pull-pending.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("quarantines a new tree and restores the old one after an interrupted uncommitted swap", async () => {
    const remote = await bare();
    const home = path.join(await tempDir(), "home");
    const { runtime } = capture(home);
    await setupAndPush(home, remote.url, await skill("Original"));
    const library = path.join(home, "library");
    const backup = path.join(home, "tmp", "pull-library-previous");
    await cp(library, backup, { recursive: true });
    await writeFile(path.join(library, ".gitignore"), "# candidate change\n");
    await writeFile(
      path.join(home, "tmp", "pull-pending.json"),
      '{"schemaVersion":1,"phase":"prepared"}\n',
    );
    expect(await run(["node", "arsenal", "list", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(await readFile(path.join(library, ".gitignore"), "utf8")).not.toContain(
      "candidate change",
    );
    const quarantine = (await readdir(path.join(home, "tmp"))).find((name) =>
      name.startsWith("pull-interrupted-"),
    );
    expect(quarantine).toBeDefined();
    expect(
      await readFile(path.join(home, "tmp", quarantine ?? "", ".gitignore"), "utf8"),
    ).toContain("candidate change");
  });

  it("rejects case-folded directory collisions before checkout", async () => {
    const remote = await bare();
    await setupAndPush(path.join(await tempDir(), "writer"), remote.url, await skill("Original"));
    const clone = path.join(await tempDir(), "rogue");
    await git(path.dirname(clone), "clone", remote.directory, clone);
    await git(clone, "config", "user.name", "Rogue");
    await git(clone, "config", "user.email", "rogue@example.com");
    // Construct the conflicting path in Git's index without asking a case-insensitive
    // filesystem to materialize both `references` and `References` directories.
    const blobPath = path.join(clone, "case-fold-collision");
    await writeFile(blobPath, "conflict\n");
    const oid = await git(clone, "hash-object", "-w", blobPath);
    await rm(blobPath);
    await git(
      clone,
      "update-index",
      "--add",
      "--cacheinfo",
      `100644,${oid},skills/demo/References/extra.md`,
    );
    await git(clone, "commit", "-m", "colliding path");
    await git(clone, "push", "origin", "main");
    const home = path.join(await tempDir(), "reader");
    const { runtime, io } = capture(home);
    expect(await run(["node", "arsenal", "setup", "--repo", remote.url, "--json"], runtime)).toBe(
      ExitCode.success,
    );
    io.out = "";
    expect(await run(["node", "arsenal", "pull", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(JSON.parse(io.out)).toMatchObject({ ok: false, error: { code: "conflict" } });
    await expect(access(path.join(home, "library", "skills", "demo"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("recovers an interrupted swap before initializing or reading the library", async () => {
    const remote = await bare();
    const home = path.join(await tempDir(), "home");
    const { runtime, io } = capture(home);
    await setupAndPush(home, remote.url, await skill("Original"));
    const library = path.join(home, "library");
    await rename(library, path.join(home, "tmp", "pull-library-previous"));
    await writeFile(path.join(home, "tmp", "pull-pending.json"), '{"schemaVersion":1}\n');
    io.out = "";
    expect(await run(["node", "arsenal", "list", "--json"], runtime)).toBe(ExitCode.conflict);
    expect(await readFile(path.join(library, "skills", "demo", "SKILL.md"), "utf8")).toContain(
      "Original",
    );
    io.out = "";
    expect(await run(["node", "arsenal", "list", "--json"], runtime)).toBe(ExitCode.success);
    expect(JSON.parse(io.out)).toMatchObject({ data: { skills: [{ id: "demo" }] } });
  });
});
