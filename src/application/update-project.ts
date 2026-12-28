import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { requireAgent, type AgentId } from "../agents/adapters.js";
import { conflict, isNodeError, notFound } from "../domain/errors.js";
import type { LibrarySkillRecord, ProjectLock, ProjectSkillRecord } from "../domain/schemas.js";
import { assertSkillId } from "../domain/skill-id.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { readProjectLock, writeProjectLock } from "../project/lockfile.js";
import { sourceForProject } from "../project/source.js";
import { assertInsideRoot, portableRelative } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { publishSkillDirectory } from "../storage/publish.js";
import { hashSkillTree, readSkillTree, type SkillFile } from "../storage/skill-tree.js";

export type UpdateStatus = "updated" | "unchanged" | "skipped";

export type UpdateResult = {
  id: string;
  agent: AgentId;
  status: UpdateStatus;
  path: string;
  contentHash: string;
};

type GlobalTree = SkillFile[] | null | { error: unknown };

type PlannedUpdate = {
  id: string;
  agent: AgentId;
  destination: string;
  relativePath: string;
  contentHash: string;
  source: ProjectSkillRecord["source"];
  files: SkillFile[] | null;
  status: UpdateStatus;
  record: ProjectSkillRecord | undefined;
};

function projectMutationLock(projectDir: string): string {
  const digest = createHash("sha256").update(path.resolve(projectDir)).digest("hex").slice(0, 16);
  return path.join(tmpdir(), "arsenal-locks", digest);
}

async function onDiskHash(directory: string): Promise<string | null> {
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

function withTarget(
  record: ProjectSkillRecord | undefined,
  agentId: AgentId,
  relativePath: string,
  contentHash: string,
  source: ProjectSkillRecord["source"],
): ProjectSkillRecord {
  const kept = (record?.targets ?? []).filter((item) => item.agent !== agentId);
  return {
    source,
    contentHash,
    targets: [...kept, { agent: agentId, path: relativePath }],
  };
}

export async function updateProjectSkills(input: {
  home: string;
  projectDir: string;
  agentIds: readonly AgentId[];
  /**
   * True when agentIds came from the project lock rather than --agent or detection: then only
   * copies the lock records for each agent are touched, and a named skill must already be there.
   */
  recordedOnly?: boolean;
  skillIds: readonly string[];
  replace: boolean;
}): Promise<{ results: UpdateResult[]; warnings: string[] }> {
  const named = input.skillIds.map((skillId) => assertSkillId(skillId));
  const layout = await ensureLibrary(input.home);
  const warnings: string[] = [];

  // Snapshot global metadata and bytes together; pull can replace the library once this lock ends.
  // Release the library lock before acquiring the project lock to avoid lock-order inversion.
  const { libraryLock, globalTrees } = await withLock(layout.libraryLockPath, async () => {
    const libraryLock = await readLibraryLock(layout);
    const globalTrees = new Map<string, GlobalTree>();
    for (const id of named.length > 0 ? named : Object.keys(libraryLock.skills)) {
      if (libraryLock.skills[id] === undefined) continue;
      const directory = path.join(layout.skillsRoot, id);
      try {
        const info = await lstat(directory);
        globalTrees.set(
          id,
          info.isDirectory() && !info.isSymbolicLink() ? await readSkillTree(directory) : null,
        );
      } catch (error: unknown) {
        // A global tree may not be needed (unchanged or locally edited project copy).
        // Defer its read error until the update actually needs those bytes.
        globalTrees.set(id, isNodeError(error, "ENOENT") ? null : { error });
      }
    }
    return { libraryLock, globalTrees };
  });

  return withLock(projectMutationLock(input.projectDir), async () => {
    const lock = await readProjectLock(input.projectDir);
    const next: ProjectLock = { schemaVersion: 1, skills: { ...lock.skills } };
    const ids = named.length > 0 ? named : Object.keys(lock.skills).sort();
    const plans: PlannedUpdate[] = [];

    const recordedOnly = input.recordedOnly === true;
    if (recordedOnly) {
      for (const id of named) {
        const recordedAgents = next.skills[id]?.targets.map((target) => target.agent) ?? [];
        if (!input.agentIds.some((agentId) => recordedAgents.includes(agentId))) {
          throw notFound(`Project skill ${id} is not installed. Use arsenal get ${id}.`);
        }
      }
    }
    for (const agentId of input.agentIds) {
      const agent = requireAgent(agentId);
      for (const id of ids) {
        const global: LibrarySkillRecord | undefined = libraryLock.skills[id];
        const record = next.skills[id];
        const target = record?.targets.find((item) => item.agent === agentId);
        if (recordedOnly && target === undefined) {
          continue;
        }
        const destination = assertInsideRoot(
          input.projectDir,
          target !== undefined
            ? path.join(input.projectDir, target.path)
            : path.join(agent.projectSkillRoot(input.projectDir), id),
        );
        const relativePath = portableRelative(input.projectDir, destination);
        if (global === undefined) {
          if (named.length > 0) {
            throw notFound(`Global skill ${id} was not found.`);
          }
          continue;
        }
        const diskHash = await onDiskHash(destination);
        const source = sourceForProject(global);
        if (diskHash === null && named.length === 0) {
          // A skill recorded only for other agents has nothing to refresh for this one.
          if (target !== undefined) {
            warnings.push(`Left ${id} missing. Pass the skill id to copy it again.`);
          }
          continue;
        }
        // A copy the lock does not record for this agent is unmanaged: it may be hand-written,
        // so it is protected exactly like a locally edited copy.
        const unmanaged = diskHash !== null && (record === undefined || target === undefined);
        const locallyEdited =
          diskHash !== null && record !== undefined && diskHash !== record.contentHash;
        if ((unmanaged || locallyEdited) && diskHash !== global.contentHash && !input.replace) {
          const reason = unmanaged ? "is not managed by Arsenal" : "has local edits";
          if (named.length > 0) {
            throw conflict(`Project skill ${id} ${reason}. Pass --replace to overwrite it.`);
          }
          warnings.push(`Left ${id} in place because the project copy ${reason}.`);
          plans.push({
            id,
            agent: agentId,
            destination,
            relativePath,
            contentHash: diskHash ?? global.contentHash,
            source,
            files: null,
            status: "skipped",
            record,
          });
          continue;
        }
        if (diskHash === global.contentHash) {
          plans.push({
            id,
            agent: agentId,
            destination,
            relativePath,
            contentHash: global.contentHash,
            source,
            files: null,
            status: "unchanged",
            record,
          });
          continue;
        }
        const files = globalTrees.get(id);
        if (files === undefined || files === null) {
          throw notFound(`Global skill ${id} was not found.`);
        }
        if (!Array.isArray(files)) throw files.error;
        plans.push({
          id,
          agent: agentId,
          destination,
          relativePath,
          contentHash: global.contentHash,
          source,
          files,
          status: "updated",
          record,
        });
      }
    }

    const results: UpdateResult[] = [];
    for (const plan of plans) {
      if (plan.files !== null) {
        await publishSkillDirectory(layout.tmpRoot, plan.destination, plan.files);
      }
      // Read the current record: an earlier plan for another agent may have updated it.
      const recorded = next.skills[plan.id];
      const target = recorded?.targets.find((item) => item.agent === plan.agent);
      const lockMatches =
        recorded !== undefined &&
        recorded.contentHash === plan.contentHash &&
        target?.path === plan.relativePath;
      if (plan.status !== "skipped" && !lockMatches) {
        next.skills[plan.id] = withTarget(
          recorded,
          plan.agent,
          plan.relativePath,
          plan.contentHash,
          plan.source,
        );
      }
      results.push({
        id: plan.id,
        agent: plan.agent,
        status: plan.status,
        path: plan.relativePath,
        contentHash: plan.contentHash,
      });
    }

    if (JSON.stringify(next) !== JSON.stringify(lock)) {
      await writeProjectLock(input.projectDir, next);
    }
    return { results, warnings };
  });
}
