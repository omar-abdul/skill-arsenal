import { lstat } from "node:fs/promises";
import path from "node:path";
import { requireAgent, type AgentId } from "../agents/adapters.js";
import { isNodeError } from "../domain/errors.js";
import { ensureLibrary, readLibraryLock } from "../library/store.js";
import { scanSkillDirectory } from "../library/scan.js";
import { classifyDrift, type DriftKind } from "../project/drift.js";
import { readProjectLock } from "../project/lockfile.js";
import { assertInsideRoot, portableRelative } from "../security/paths.js";
import { withLock } from "../storage/lock.js";
import { hashSkillTree, readSkillTree } from "../storage/skill-tree.js";

export type ProjectDriftRow = {
  id: string;
  agent: AgentId;
  status: DriftKind;
  path: string;
  contentHash: string | null;
  globalHash: string | null;
};

export type LibraryDriftRow = {
  id: string;
  contentHash: string;
  projectStatus: DriftKind | "absent";
};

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

export async function projectStatus(input: {
  home: string;
  projectDir: string;
  agentId: AgentId;
}): Promise<{ project: ProjectDriftRow[]; library: LibraryDriftRow[]; warnings: string[] }> {
  const layout = await ensureLibrary(input.home);
  const libraryLock = await withLock(layout.libraryLockPath, () => readLibraryLock(layout));
  const projectLock = await readProjectLock(input.projectDir);
  const root = requireAgent(input.agentId).projectSkillRoot(input.projectDir);
  const scanned = await scanSkillDirectory(root);
  const rows: ProjectDriftRow[] = [];
  const seen = new Set<string>();

  for (const skill of scanned.skills) {
    seen.add(skill.id);
    const relativePath = portableRelative(input.projectDir, skill.directory);
    const record = projectLock.skills[skill.id];
    const managed =
      record !== undefined &&
      record.targets.some(
        (target) => target.agent === input.agentId && target.path === relativePath,
      );
    const globalHash = libraryLock.skills[skill.id]?.contentHash ?? null;
    rows.push({
      id: skill.id,
      agent: input.agentId,
      status: classifyDrift({
        onDiskHash: skill.contentHash,
        lockHash: managed ? record.contentHash : null,
        globalHash,
      }),
      path: relativePath,
      contentHash: skill.contentHash,
      globalHash,
    });
  }

  for (const [id, record] of Object.entries(projectLock.skills)) {
    const target = record.targets.find((item) => item.agent === input.agentId);
    if (target === undefined || seen.has(id)) {
      continue;
    }
    const destination = assertInsideRoot(
      input.projectDir,
      path.join(input.projectDir, target.path),
    );
    const onDiskHash = await directoryHash(destination);
    const globalHash = libraryLock.skills[id]?.contentHash ?? null;
    rows.push({
      id,
      agent: input.agentId,
      status: classifyDrift({
        onDiskHash,
        lockHash: record.contentHash,
        globalHash,
      }),
      path: target.path,
      contentHash: onDiskHash,
      globalHash,
    });
  }

  rows.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

  const library: LibraryDriftRow[] = Object.entries(libraryLock.skills)
    .map(([id, record]): LibraryDriftRow => {
      const projectRow = rows.find((row) => row.id === id);
      return {
        id,
        contentHash: record.contentHash,
        projectStatus: projectRow?.status ?? "absent",
      };
    })
    .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));

  return { project: rows, library, warnings: scanned.warnings };
}

/** Most attention-worthy first: a library row reports the worst state among its project copies. */
const driftSeverity: readonly DriftKind[] = [
  "modified",
  "missing",
  "outdated",
  "unmanaged",
  "current",
];

export async function projectStatusForAgents(input: {
  home: string;
  projectDir: string;
  agentIds: readonly AgentId[];
}): Promise<{ project: ProjectDriftRow[]; library: LibraryDriftRow[]; warnings: string[] }> {
  const project: ProjectDriftRow[] = [];
  const warnings: string[] = [];
  let library: LibraryDriftRow[] = [];
  for (const agentId of input.agentIds) {
    const reported = await projectStatus({
      home: input.home,
      projectDir: input.projectDir,
      agentId,
    });
    project.push(...reported.project);
    warnings.push(...reported.warnings);
    library = reported.library;
  }
  library = library.map((row) => {
    const states = project.filter((item) => item.id === row.id).map((item) => item.status);
    const worst = driftSeverity.find((state) => states.includes(state));
    return { ...row, projectStatus: worst ?? "absent" };
  });
  project.sort((left, right) =>
    left.id === right.id ? (left.agent < right.agent ? -1 : 1) : left.id < right.id ? -1 : 1,
  );
  return { project, library, warnings: [...new Set(warnings)] };
}
