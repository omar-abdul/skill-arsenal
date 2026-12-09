import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AgentId } from "../agents/adapters.js";
import { conflict, invalidArguments, isNodeError, notFound } from "../domain/errors.js";
import type { ProjectLock } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { readProjectLock, writeProjectLock } from "../project/lockfile.js";
import { assertInsideRoot } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { removeSkillDirectory } from "../storage/remove-tree.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";

export type RemoveResult = {
  id: string;
  agent: AgentId;
  status: "removed";
  path: string;
};

function projectMutationLock(projectDir: string): string {
  const digest = createHash("sha256").update(path.resolve(projectDir)).digest("hex").slice(0, 16);
  return path.join(tmpdir(), "arsenal-locks", digest);
}

async function directoryHash(directory: string): Promise<string | null> {
  try {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      return null;
    }
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return null;
    }
    throw error;
  }
  return hashSkillTree(await readSkillTree(directory));
}

/** Removes the copies for `agentIds`, or every recorded copy when it is omitted. */
export async function removeProjectSkill(input: {
  projectDir: string;
  agentIds?: readonly AgentId[];
  skillId: string;
  replace: boolean;
}): Promise<RemoveResult[]> {
  const id = assertSkillId(input.skillId);
  return withLock(projectMutationLock(input.projectDir), async () => {
    const lock = await readProjectLock(input.projectDir);
    const record = lock.skills[id];
    const selected = (agent: AgentId): boolean =>
      input.agentIds === undefined || input.agentIds.includes(agent);
    const targets = record?.targets.filter((target) => selected(target.agent)) ?? [];
    if (record === undefined || targets.length === 0) {
      throw notFound(`Project skill ${id} is not managed. Unmanaged skills are left in place.`);
    }
    const destinations = targets.map((target) => ({
      agent: target.agent,
      path: target.path,
      destination: assertInsideRoot(input.projectDir, path.join(input.projectDir, target.path)),
    }));
    for (const target of destinations) {
      const hash = await directoryHash(target.destination);
      if (hash !== null && hash !== record.contentHash && !input.replace) {
        throw conflict(`Project skill ${id} has local edits. Pass --replace to remove it anyway.`);
      }
    }
    // Check every selected copy before deleting any of them.
    const kept = record.targets.filter((target) => !selected(target.agent));
    for (const target of destinations) {
      const stillUsed = kept.some((item) => item.path === target.path);
      if (!stillUsed) {
        await removeSkillDirectory(input.projectDir, target.destination);
      }
    }
    const next: ProjectLock = { schemaVersion: 1, skills: { ...lock.skills } };
    if (kept.length === 0) {
      delete next.skills[id];
    } else {
      next.skills[id] = { ...record, targets: kept };
    }
    await writeProjectLock(input.projectDir, next);
    if (destinations.length === 0) {
      throw invalidArguments(`Project skill ${id} has no target to remove.`);
    }
    return destinations
      .map((target): RemoveResult => ({
        id,
        agent: target.agent,
        status: "removed",
        path: target.path,
      }))
      .sort((left, right) => (left.agent < right.agent ? -1 : left.agent > right.agent ? 1 : 0));
  });
}
