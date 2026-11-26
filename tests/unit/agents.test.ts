import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { requireAgent } from "../../src/agents/adapters.js";
import { detectAgentFromEnvironment, detectAgentFromProject } from "../../src/agents/detect.js";
import { resolveAgentIds } from "../../src/application/agents.js";

const directories: string[] = [];

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-agent-"));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("agent selection", () => {
  it("uses the shared skills folder unless the environment names another agent", () => {
    expect(detectAgentFromEnvironment({})).toBeNull();
    expect(requireAgent("agents").projectSkillRoot("/work")).toBe(
      path.join("/work", ".agents", "skills"),
    );
    expect(detectAgentFromEnvironment({ CURSOR_AGENT: "1" })).toBe("cursor");
    expect(requireAgent("cursor").projectSkillRoot("/work")).toBe(
      path.join("/work", ".agents", "skills"),
    );
    expect(requireAgent("pi").projectSkillRoot("/work")).toBe(
      path.join("/work", ".agents", "skills"),
    );
    expect(detectAgentFromEnvironment({ CLAUDECODE: "1" })).toBe("claude-code");
    expect(requireAgent("claude-code").projectSkillRoot("/work")).toBe(
      path.join("/work", ".claude", "skills"),
    );
  });

  it("reads a single project marker and ignores an ambiguous project", async () => {
    const project = await tempDir();
    await mkdir(path.join(project, ".pi"));
    expect(await detectAgentFromProject(project)).toBe("pi");
    await mkdir(path.join(project, ".claude"));
    expect(await detectAgentFromProject(project)).toBeNull();
  });

  it("lets an explicit agent win, then the environment, then the generic folder", async () => {
    const project = await tempDir();
    const home = await tempDir();
    expect(
      await resolveAgentIds({
        home,
        explicit: ["claude-code"],
        env: { CURSOR_AGENT: "1" },
        projectDir: project,
      }),
    ).toEqual(["claude-code"]);
    expect(
      await resolveAgentIds({
        home,
        explicit: [],
        env: { CODEX_THREAD_ID: "thread" },
        projectDir: project,
      }),
    ).toEqual(["codex"]);
    expect(
      await resolveAgentIds({
        home,
        explicit: [],
        env: {},
        projectDir: project,
      }),
    ).toEqual(["agents"]);
  });
});
