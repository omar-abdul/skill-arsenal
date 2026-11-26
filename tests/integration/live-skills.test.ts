import { createHash } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { parseSkillDocument } from "../../src/library/frontmatter.js";
import { run } from "../../src/run.js";
import { readSkillTree } from "../../src/storage/skill-tree.js";
import type { Runtime } from "../../src/runtime.js";

const LIVE_TIMEOUT_MS = 900_000;
const liveTestsEnabled = process.env["ARSENAL_LIVE_TESTS"] === "1";

const LIVE_SKILLS = [
  {
    id: "find-skills",
    repoUrl: "https://github.com/vercel-labs/skills",
  },
  {
    id: "hyperframes-cli",
    repoUrl: "https://github.com/heygen-com/hyperframes",
  },
  {
    id: "agent-browser",
    repoUrl: "https://github.com/vercel-labs/agent-browser",
  },
] as const;

const directories: string[] = [];

async function tempDir(prefix = "arsenal-live-"): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

function capture(
  home: string,
  cwd: string,
): { runtime: Runtime; io: { out: string; err: string } } {
  const io = { out: "", err: "" };
  const runtime: Runtime = {
    cwd,
    env: { ARSENAL_HOME: home },
    stdout: (text) => {
      io.out += text;
    },
    stderr: (text) => {
      io.err += text;
    },
  };
  return { runtime, io };
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function expectSameSkillTrees(globalDir: string, projectDir: string): Promise<void> {
  const globalFiles = await readSkillTree(globalDir);
  const projectFiles = await readSkillTree(projectDir);
  expect(projectFiles.map((file) => file.relativePath).sort()).toEqual(
    globalFiles.map((file) => file.relativePath).sort(),
  );
  for (const globalFile of globalFiles) {
    const projectFile = projectFiles.find((file) => file.relativePath === globalFile.relativePath);
    expect(projectFile?.bytes.equals(globalFile.bytes)).toBe(true);
  }
}

async function assertCommand(
  code: number,
  expected: number,
  io: { out: string; err: string },
  label: string,
): Promise<void> {
  if (code !== expected) {
    throw new Error(
      `${label}: expected exit ${expected}, got ${code}\nstdout:\n${io.out}\nstderr:\n${io.err}`,
    );
  }
}

async function exerciseLiveSkill(
  skillId: string,
  repoUrl: string,
  runtime: Runtime,
  io: { out: string; err: string },
  home: string,
  project: string,
  installArgv: string[] = ["node", "arsenal", "install", skillId, "--json"],
): Promise<void> {
  await assertCommand(
    await run(installArgv, runtime),
    ExitCode.success,
    io,
    `install ${skillId}`,
  );
  const installed = JSON.parse(io.out) as { ok: boolean; data: { id: string; status: string } };
  expect(installed.ok).toBe(true);
  expect(installed.data.id).toBe(skillId);
  expect(installed.data.status).toBe("installed");
  io.out = "";

  const skillMdPath = path.join(home, "library", "skills", skillId, "SKILL.md");
  const skillMd = await readFile(skillMdPath, "utf8");
  const document = parseSkillDocument(skillMd);

  const registry = JSON.parse(
    await readFile(path.join(home, "library", "registry.json"), "utf8"),
  ) as {
    skills: {
      id: string;
      name: string;
      description: string;
      source: { kind: string; path: string };
    }[];
  };
  const entry = registry.skills.find((skill) => skill.id === skillId);
  expect(entry).toEqual(
    expect.objectContaining({
      id: skillId,
      name: skillId,
      description: document.description,
      source: { kind: "local", path: `skills/${skillId}` },
    }),
  );

  const lock = JSON.parse(
    await readFile(path.join(home, "library", "library.lock.json"), "utf8"),
  ) as {
    skills: Record<
      string,
      {
        source: { kind: string; url: string; revision: string; ref?: string; path?: string };
      }
    >;
  };
  const lockSource = lock.skills[skillId]?.source;
  expect(lockSource).toMatchObject({
    kind: "git",
    url: repoUrl,
  });
  expect(lockSource?.revision).toMatch(/^[0-9a-f]{40}$/);
  if (lockSource?.path !== undefined) {
    expect(lockSource.path.length).toBeGreaterThan(0);
    expect(lockSource.path).not.toMatch(/^[\\/]/);
  }
  if (lockSource?.ref !== undefined) {
    expect(lockSource.ref.length).toBeGreaterThan(0);
  }

  const globalHash = sha256Hex(await readFile(skillMdPath));

  await assertCommand(
    await run(["node", "arsenal", "list", "--json"], runtime),
    ExitCode.success,
    io,
    `list after ${skillId}`,
  );
  const listed = JSON.parse(io.out) as {
    data: { skills: { id: string; description: string }[] };
  };
  const listedSkill = listed.data.skills.find((skill) => skill.id === skillId);
  expect(listedSkill).toEqual(
    expect.objectContaining({ id: skillId, description: document.description }),
  );
  io.out = "";

  await assertCommand(
    await run(["node", "arsenal", "get", skillId, "--json"], { ...runtime, cwd: project }),
    ExitCode.success,
    io,
    `get ${skillId}`,
  );
  const globalSkillDir = path.join(home, "library", "skills", skillId);
  const projectSkillDir = path.join(project, ".agents", "skills", skillId);
  await expectSameSkillTrees(globalSkillDir, projectSkillDir);
  expect(await readFile(path.join(projectSkillDir, "SKILL.md"), "utf8")).toBe(skillMd);
  expect(sha256Hex(await readFile(skillMdPath))).toBe(globalHash);
  io.out = "";

  await assertCommand(
    await run(["node", "arsenal", "install", skillId, "--json"], runtime),
    ExitCode.success,
    io,
    `reinstall ${skillId}`,
  );
  expect(JSON.parse(io.out)).toMatchObject({
    ok: true,
    data: { id: skillId, status: "unchanged" },
  });
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe.skipIf(!liveTestsEnabled)("live skills from skills.sh and GitHub", () => {
  it(
    "installs catalog skills, asserts registry contracts, and requires --skill for multi-skill repos",
    async () => {
      for (const { id, repoUrl } of LIVE_SKILLS) {
        const home = await tempDir();
        const project = await tempDir();
        const { runtime, io } = capture(home, home);
        await exerciseLiveSkill(id, repoUrl, runtime, io, home, project);
      }

      const home = await tempDir();
      const project = await tempDir();
      const { runtime, io } = capture(home, home);
      const repoUrl = "https://github.com/vercel-labs/skills";

      await assertCommand(
        await run(["node", "arsenal", "install", "vercel-labs/skills", "--json"], runtime),
        ExitCode.invalid,
        io,
        "install vercel-labs/skills without --skill",
      );
      io.out = "";

      await exerciseLiveSkill(
        "find-skills",
        repoUrl,
        runtime,
        io,
        home,
        project,
        [
          "node",
          "arsenal",
          "install",
          "vercel-labs/skills",
          "--skill",
          "find-skills",
          "--json",
        ],
      );
    },
    LIVE_TIMEOUT_MS,
  );
});