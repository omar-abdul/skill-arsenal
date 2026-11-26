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
import { skillFinderMarkdown } from "../templates/skill-finder.js";

const finderFiles = [
  {
    relativePath: "SKILL.md",
    bytes: Buffer.from(skillFinderMarkdown, "utf8"),
    executable: false,
  },
];

const finderHash = hashSkillFiles(finderFiles);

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

export async function initProject(input: {
  projectDir: string;
  agentIds: readonly string[];
  replace: boolean;
}): Promise<InitResult[]> {
  const agents = input.agentIds.map((agentId) => requireAgent(agentId));
  return withLock(projectMutationLock(input.projectDir), async () => {
    const lock = await readProjectLock(input.projectDir);
    const next: ProjectLock = { schemaVersion: 1, skills: { ...lock.skills } };
    const results: InitResult[] = [];
    const targets: { agent: AgentId; path: string }[] = [];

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
        } else {
          await publishSkillDirectory(tmpdir(), destination, finderFiles);
        }
      } else {
        await publishSkillDirectory(tmpdir(), destination, finderFiles);
      }
      targets.push({ agent: agent.id, path: relativePath });
      results.push({
        id: "skill-finder",
        agent: agent.id,
        status,
        path: relativePath,
        contentHash: finderHash,
      });
    }

    const previous = next.skills["skill-finder"];
    const kept = (previous?.targets ?? []).filter(
      (target) => !targets.some((planned) => planned.agent === target.agent),
    );
    const record: ProjectSkillRecord = {
      source: { kind: "bundled", id: "skill-finder" },
      contentHash: finderHash,
      targets: [...kept, ...targets],
    };
    next.skills["skill-finder"] = record;
    await writeProjectLock(input.projectDir, next);
    return results;
  });
}
