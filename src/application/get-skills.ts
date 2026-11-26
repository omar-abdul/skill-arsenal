import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireAgent, type AgentId } from "../agents/adapters.js";
import { conflict, invalidArguments, isNodeError, notFound } from "../domain/errors.js";
import type { LibrarySkillRecord, ProjectLock, ProjectSkillRecord } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { readProjectLock, writeProjectLock } from "../project/lockfile.js";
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

function sourceForProject(record: LibrarySkillRecord | undefined): ProjectSkillRecord["source"] {
  if (record === undefined || record.source.kind === "local") {
    return { kind: "local" };
  }
  if (record.source.path !== undefined) {
    if (record.source.ref !== undefined && record.source.revision !== undefined) {
      return {
        kind: "git",
        url: record.source.url,
        path: record.source.path,
        ref: record.source.ref,
        revision: record.source.revision,
      };
    }
    if (record.source.ref !== undefined) {
      return {
        kind: "git",
        url: record.source.url,
        path: record.source.path,
        ref: record.source.ref,
      };
    }
    if (record.source.revision !== undefined) {
      return {
        kind: "git",
        url: record.source.url,
        path: record.source.path,
        revision: record.source.revision,
      };
    }
    return { kind: "git", url: record.source.url, path: record.source.path };
  }
  if (record.source.ref !== undefined && record.source.revision !== undefined) {
    return {
      kind: "git",
      url: record.source.url,
      ref: record.source.ref,
      revision: record.source.revision,
    };
  }
  if (record.source.ref !== undefined) {
    return { kind: "git", url: record.source.url, ref: record.source.ref };
  }
  if (record.source.revision !== undefined) {
    return { kind: "git", url: record.source.url, revision: record.source.revision };
  }
  return { kind: "git", url: record.source.url };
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
  const libraryLock = await readLibraryLock(layout);
  const plans: PlannedSkill[] = [];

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
    plans.push({
      id,
      files,
      contentHash: hashSkillTree(files),
      source: sourceForProject(libraryLock.skills[id]),
      targets,
    });
  }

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

    for (const item of pending) {
      await publishSkillDirectory(layout.tmpRoot, item.target.destination, item.plan.files);
      results.push({
        id: item.plan.id,
        agent: item.target.agent,
        status: "installed",
        path: item.target.relativePath,
        contentHash: item.plan.contentHash,
      });
    }

    for (const plan of plans) {
      const previous = next.skills[plan.id];
      const kept = (previous?.targets ?? []).filter(
        (target) => !plan.targets.some((planned) => planned.agent === target.agent),
      );
      next.skills[plan.id] = {
        source: plan.source,
        contentHash: plan.contentHash,
        targets: [
          ...kept,
          ...plan.targets.map((target) => ({ agent: target.agent, path: target.relativePath })),
        ],
      };
    }

    await writeProjectLock(input.projectDir, next);
    return results;
  });
}
