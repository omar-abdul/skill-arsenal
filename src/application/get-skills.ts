import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireAgent, type AgentId } from "../agents/adapters.js";
import { conflict, invalidArguments, isNodeError, notFound } from "../domain/errors.js";
import type { ProjectLock, ProjectSkillRecord } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { readProjectLock, writeProjectLock } from "../project/lockfile.js";
import { sourceForProject } from "../project/source.js";
import { assertInsideRoot, portableRelative } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { publishSkillDirectory } from "../storage/publish.js";
import { hashSkillTree, readSkillTree, type SkillFile } from "../storage/skill-tree.js";

export type CopyStatus = "installed" | "unchanged";

export type GetResult = {
  id: string;
  agent: AgentId;
  status: CopyStatus;
  path: string;
  contentHash: string;
};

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

type PlannedSkill = {
  id: string;
  files: SkillFile[];
  contentHash: string;
  source: ProjectSkillRecord["source"];
  targets: { agent: AgentId; destination: string; relativePath: string }[];
};

export async function getSkills(input: {
  home: string;
  projectDir: string;
  agentIds: readonly string[];
  skillIds: readonly string[];
  replace: boolean;
}): Promise<GetResult[]> {
  if (input.skillIds.length === 0) {
    throw invalidArguments(
      "Pass at least one skill id. Interactive selection is not implemented yet.",
    );
  }
  const layout = await ensureLibrary(input.home);
  const agents = input.agentIds.map((agentId) => requireAgent(agentId));
  const plans = await withLock(layout.libraryLockPath, async (): Promise<PlannedSkill[]> => {
    const libraryLock = await readLibraryLock(layout);
    const planned: PlannedSkill[] = [];
    for (const requested of input.skillIds) {
      const id = assertSkillId(requested);
      const skillRoot = path.join(layout.skillsRoot, id);
      if (!(await pathExists(skillRoot))) {
        throw notFound(
          `Global skill ${id} was not found. Run \`arsenal install ${id}\` to fetch it.`,
        );
      }
      const files = await readSkillTree(skillRoot);
      const targets = agents.map((agent) => {
        const destination = assertInsideRoot(
          input.projectDir,
          path.join(agent.projectSkillRoot(input.projectDir), id),
        );
        return {
          agent: agent.id,
          destination,
          relativePath: portableRelative(input.projectDir, destination),
        };
      });
      planned.push({
        id,
        files,
        contentHash: hashSkillTree(files),
        source: sourceForProject(libraryLock.skills[id]),
        targets,
      });
    }
    return planned;
  });

  return withLock(projectMutationLock(input.projectDir), async () => {
    const results: GetResult[] = [];
    const lock = await readProjectLock(input.projectDir);
    const next: ProjectLock = { schemaVersion: 1, skills: { ...lock.skills } };
    const pending: { plan: PlannedSkill; target: PlannedSkill["targets"][number] }[] = [];

    for (const plan of plans) {
      for (const target of plan.targets) {
        if (await pathExists(target.destination)) {
          const currentHash = hashSkillTree(await readSkillTree(target.destination));
          if (currentHash !== plan.contentHash && !input.replace) {
            throw conflict(
              `Project skill ${plan.id} differs from the global copy. Pass --replace to overwrite it.`,
            );
          }
          if (currentHash === plan.contentHash) {
            results.push({
              id: plan.id,
              agent: target.agent,
              status: "unchanged",
              path: target.relativePath,
              contentHash: plan.contentHash,
            });
            continue;
          }
        }
        pending.push({ plan, target });
      }
    }

    // Agents that share a skill folder (codex and pi both read .agents/skills) need one write.
    const written = new Set<string>();
    const completed = new Set<PlannedSkill["targets"][number]>(
      plans.flatMap((plan) =>
        plan.targets.filter((target) => !pending.some((item) => item.target === target)),
      ),
    );
    const recordCompleted = (): void => {
      for (const plan of plans) {
        const done = plan.targets.filter((target) => completed.has(target));
        if (done.length === 0) continue;
        const previous = next.skills[plan.id];
        const kept = (previous?.targets ?? []).filter(
          (target) => !done.some((planned) => planned.agent === target.agent),
        );
        next.skills[plan.id] = {
          source: plan.source,
          contentHash: plan.contentHash,
          targets: [
            ...kept,
            ...done.map((target) => ({ agent: target.agent, path: target.relativePath })),
          ],
        };
      }
    };

    try {
      for (const item of pending) {
        if (!written.has(item.target.destination)) {
          await publishSkillDirectory(layout.tmpRoot, item.target.destination, item.plan.files);
          written.add(item.target.destination);
        }
        completed.add(item.target);
        results.push({
          id: item.plan.id,
          agent: item.target.agent,
          status: "installed",
          path: item.target.relativePath,
          contentHash: item.plan.contentHash,
        });
      }
    } catch (error: unknown) {
      // Copies already written stay managed, so a retry sees them as unchanged, not unmanaged.
      recordCompleted();
      await writeProjectLock(input.projectDir, next);
      throw error;
    }

    recordCompleted();
    await writeProjectLock(input.projectDir, next);
    return results;
  });
}
