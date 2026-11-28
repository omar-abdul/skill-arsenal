import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireAgent, type AgentId } from "../agents/adapters.js";
import { conflict, isNodeError } from "../domain/errors.js";
import type { ProjectLock, ProjectSkillRecord } from "../domain/schemas.js";
import { readProjectLock, writeProjectLock } from "../project/lockfile.js";
import { assertInsideRoot, portableRelative } from "../security/paths.js";
import { hashSkillFiles } from "../storage/hash.js";
import { withLock } from "../storage/lock.js";
import { publishSkillDirectory } from "../storage/publish.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";
import { syncProjectAgentsMd, type AgentsMdStatus } from "./agents-md.js";
import { skillFinderMarkdown, type FinderRunner } from "../templates/skill-finder.js";

function projectMutationLock(projectDir: string): string {
  const digest = createHash("sha256").update(path.resolve(projectDir)).digest("hex").slice(0, 16);
  return path.join(tmpdir(), "arsenal-locks", digest);
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

export type InitResult = {
  id: "skill-finder";
  agent: AgentId;
  status: "installed" | "unchanged";
  path: string;
  contentHash: string;
};

export type InitProjectOutput = {
  results: InitResult[];
  agentsMd: AgentsMdStatus;
};

export async function initProject(input: {
  projectDir: string;
  agentIds: readonly string[];
  replace: boolean;
  runner: FinderRunner;
  version: string;
}): Promise<InitProjectOutput> {
  const agents = input.agentIds.map((agentId) => requireAgent(agentId));
  const finderFiles = [
    {
      relativePath: "SKILL.md",
      bytes: Buffer.from(skillFinderMarkdown(input.runner, input.version), "utf8"),
      executable: false,
    },
  ];
  const finderHash = hashSkillFiles(finderFiles);
  return withLock(projectMutationLock(input.projectDir), async () => {
    const lock = await readProjectLock(input.projectDir);
    const next: ProjectLock = { schemaVersion: 1, skills: { ...lock.skills } };
    const previous = next.skills["skill-finder"];
    const kept = (previous?.targets ?? []).filter(
      (target) => !agents.some((agent) => agent.id === target.agent),
    );
    if (kept.length > 0 && previous?.contentHash !== finderHash) {
      throw conflict(
        "Changing Skill Finder requires selecting all previously installed agent targets and passing --replace. Other project copies were left unchanged.",
      );
    }
    const plans: {
      agent: AgentId;
      path: string;
      destination: string;
      status: InitResult["status"];
    }[] = [];

    // Check every selected target before publishing any of them.
    for (const agent of agents) {
      const destination = assertInsideRoot(
        input.projectDir,
        path.join(agent.projectSkillRoot(input.projectDir), "skill-finder"),
      );
      const relativePath = portableRelative(input.projectDir, destination);
      let status: InitResult["status"] = "installed";
      if (await pathExists(destination)) {
        const currentHash = hashSkillTree(await readSkillTree(destination));
        if (currentHash === finderHash) {
          status = "unchanged";
        } else if (!input.replace) {
          throw conflict(
            "Project Skill Finder differs from the bundled copy. Pass --replace to overwrite it.",
          );
        }
      }
      plans.push({ agent: agent.id, path: relativePath, destination, status });
    }

    const agentsMd = await syncProjectAgentsMd({
      projectDir: input.projectDir,
      version: input.version,
      replace: input.replace,
    });

    const results: InitResult[] = [];
    for (const plan of plans) {
      if (plan.status !== "unchanged") {
        await publishSkillDirectory(tmpdir(), plan.destination, finderFiles);
      }
      results.push({
        id: "skill-finder",
        agent: plan.agent,
        status: plan.status,
        path: plan.path,
        contentHash: finderHash,
      });
    }

    const record: ProjectSkillRecord = {
      source: { kind: "bundled", id: "skill-finder" },
      contentHash: finderHash,
      targets: [...kept, ...plans.map((plan) => ({ agent: plan.agent, path: plan.path }))],
    };
    next.skills["skill-finder"] = record;
    await writeProjectLock(input.projectDir, next);
    return { results, agentsMd };
  });
}
