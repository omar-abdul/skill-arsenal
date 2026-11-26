import { requireAgent } from "../agents/adapters.js";
import { scanSkillDirectory } from "../library/scan.js";
import { refreshLibraryCatalog } from "../library/catalog.js";
import { readProjectLock } from "../project/lockfile.js";
import { portableRelative } from "../security/paths.js";
import { ensureLibrary } from "../library/store.js";
import { skillInstalledInProject } from "./agents.js";

export type ListedSkill = {
  id: string;
  description: string;
  tags: string[];
  contentHash: string;
  installedInProject: boolean;
};

export async function listGlobalSkills(input: {
  home: string;
  projectDir: string;
}): Promise<{ skills: ListedSkill[]; warnings: string[] }> {
  const layout = await ensureLibrary(input.home);
  const scanned = await refreshLibraryCatalog(layout);
  const skills: ListedSkill[] = [];
  for (const skill of scanned.skills) {
    skills.push({
      id: skill.id,
      description: skill.description,
      tags: skill.tags,
      contentHash: skill.contentHash,
      installedInProject: await skillInstalledInProject(input.projectDir, skill.id),
    });
  }
  return { skills, warnings: scanned.warnings };
}

export type ProjectSkillStatus = "managed" | "unmanaged" | "missing";

export type ProjectSkillRow = {
  id: string;
  description: string;
  status: ProjectSkillStatus;
};

export async function listProjectSkills(input: {
  agentId: string;
  lockSkills: Readonly<Record<string, { targets: { agent: string; path: string }[] }>>;
  scanned: { id: string; description: string; relativePath: string }[];
}): Promise<ProjectSkillRow[]> {
  const rows: ProjectSkillRow[] = [];
  const seen = new Set<string>();
  for (const skill of input.scanned) {
    seen.add(skill.id);
    const record = input.lockSkills[skill.id];
    const managed =
      record !== undefined &&
      record.targets.some(
        (target) => target.agent === input.agentId && target.path === skill.relativePath,
      );
    rows.push({
      id: skill.id,
      description: skill.description,
      status: managed ? "managed" : "unmanaged",
    });
  }
  for (const [id, record] of Object.entries(input.lockSkills)) {
    if (seen.has(id)) {
      continue;
    }
    const targeted = record.targets.some((target) => target.agent === input.agentId);
    if (!targeted) {
      continue;
    }
    rows.push({ id, description: "", status: "missing" });
  }
  rows.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return rows;
}

export function projectSkillRoot(projectDir: string, agentId: string): string {
  return requireAgent(agentId).projectSkillRoot(projectDir);
}

export async function listInstalledProjectSkills(input: {
  projectDir: string;
  agentId: string;
}): Promise<{ skills: ProjectSkillRow[]; warnings: string[] }> {
  const root = projectSkillRoot(input.projectDir, input.agentId);
  const scanned = await scanSkillDirectory(root);
  const lock = await readProjectLock(input.projectDir);
  const skills = await listProjectSkills({
    agentId: input.agentId,
    lockSkills: lock.skills,
    scanned: scanned.skills.map((skill) => ({
      id: skill.id,
      description: skill.description,
      relativePath: portableRelative(input.projectDir, skill.directory),
    })),
  });
  return { skills, warnings: scanned.warnings };
}
