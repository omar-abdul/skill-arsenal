import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { run } from "../../src/run.js";

const exec = promisify(execFile);
const directories: string[] = [];

async function tempHome(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-list-remotes-"));
  directories.push(directory);
  return path.join(directory, "personal home");
}

async function arsenal(home: string, ...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(["node", "arsenal", ...args], {
    cwd: path.dirname(home),
    env: { ARSENAL_HOME: home },
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      err += text;
    },
  });
  return { code, out, err };
}

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("arsenal remote", () => {
  it("reports no remote without creating the Arsenal home", async () => {
    const home = await tempHome();

    const result = await arsenal(home, "remote", "--json");

    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ ok: true, data: { remotes: [] } });
    await expect(access(home)).rejects.toThrow();
  });

  it("does not report remotes of a repository above a library without Git", async () => {
    const home = await tempHome();
    await mkdir(path.join(home, "library"), { recursive: true });
    await exec("git", ["init", "--", home]);
    await exec("git", ["-C", home, "remote", "add", "origin", "https://example.com/outer.git"]);

    const result = await arsenal(home, "remote");

    expect(result.code).toBe(0);
    expect(result.out).toContain("No remote is configured");
  });

  it("lists configured remotes and masks credentials added outside Arsenal", async () => {
    const home = await tempHome();
    const url = "https://example.com/me/skills.git";
    expect((await arsenal(home, "setup", "--repo", url)).code).toBe(0);
    const library = path.join(home, "library");
    await exec("git", [
      "-C",
      library,
      "remote",
      "add",
      "backup",
      "https://secret-token@example.com/me/backup.git",
    ]);
    await exec("git", [
      "-C",
      library,
      "config",
      "remote.backup.pushurl",
      "https://me:secret-password@example.com/me/push.git?key=secret-query",
    ]);

    const json = await arsenal(home, "remote", "--json");
    const human = await arsenal(home, "remote");

    expect(json.code).toBe(0);
    expect(JSON.parse(json.out)).toMatchObject({
      data: {
        remotes: [
          { name: "origin", urls: [url], pushUrls: [] },
          {
            name: "backup",
            urls: ["https://***@example.com/me/backup.git"],
            pushUrls: ["https://***@example.com/me/push.git"],
          },
        ],
      },
    });
    expect(human.out).toContain(`origin\t${url}\n`);
    expect(`${json.out}${human.out}${human.err}`).not.toContain("secret");
  });
});
