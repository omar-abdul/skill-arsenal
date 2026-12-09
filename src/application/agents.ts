import { access } from "node:fs/promises";
import path from "node:path";
import { dedupeAgents, projectSkillRoots, requireAgent, type AgentId } from "../agents/adapters.js";
import { detectAgentFromEnvironment, detectAgentFromProject } from "../agents/detect.js";
import { ArsenalError } from "../domain/errors.js";
import { readConfig } from "../library/store.js";
import { readProjectLock } from "../project/lockfile.js";

const genericAgent: AgentId = "agents";

export async function resolveAgentIds(input: {
  home: string;
  explicit: readonly string[];
  env: NodeJS.ProcessEnv;
  projectDir: string;
}): Promise<AgentId[]> {
  const unique = dedupeAgents(input.explicit);
  if (unique.length > 0) {
    return unique.map((agentId) => requireAgent(agentId).id);
  }
  const fromEnvironment = detectAgentFromEnvironment(input.env);
  if (fromEnvironment !== null) {
    return [fromEnvironment];
  }
  const fromProject = await detectAgentFromProject(input.projectDir);
  if (fromProject !== null) {
    return [fromProject];
  }
  try {
    const config = await readConfig(input.home);
    if (config.preferredAgents.length === 1) {
      const preferred = config.preferredAgents[0];
      if (preferred !== undefined) {
        return [preferred];
      }
    }
  } catch (error: unknown) {
    if (!(error instanceof ArsenalError) || error.code !== "not_found") {
      throw error;
    }
  }
  return [genericAgent];
}

/**
 * Agents whose copies arsenal.lock.json records. Commands that act on existing project copies use
 * these when --agent is omitted, so a newly created agent folder (for example .claude after
 * `get --agent claude-code`) does not silently hide the copies made for other agents.
 * Returns an empty list when nothing is recorded.
 */
export async function recordedProjectAgents(projectDir: string): Promise<AgentId[]> {
  const lock = await readProjectLock(projectDir);
  const agents = new Set<AgentId>();
  for (const record of Object.values(lock.skills)) {
    for (const target of record.targets) {
      agents.add(target.agent);
    }
  }
  return [...agents].sort();
}

/**
 * Agents for commands that act on existing project copies. An explicit --agent wins; otherwise
 * every recorded agent, plus the detected agent when `includeDetected` is set (read-only views
 * use it to surface unmanaged skills). Falls back to detection when the lock records nothing.
 */
export async function resolveProjectAgentIds(input: {
  home: string;
  explicit: readonly string[];
  env: NodeJS.ProcessEnv;
  projectDir: string;
  includeDetected?: boolean;
}): Promise<{ agentIds: AgentId[]; fromLock: boolean }> {
  if (dedupeAgents(input.explicit).length > 0) {
    return { agentIds: await resolveAgentIds(input), fromLock: false };
  }
  const recorded = await recordedProjectAgents(input.projectDir);
  if (recorded.length === 0) {
    return { agentIds: await resolveAgentIds(input), fromLock: false };
  }
  if (input.includeDetected !== true) {
    return { agentIds: recorded, fromLock: true };
  }
  const detected = await resolveAgentIds(input);
  return { agentIds: [...new Set([...recorded, ...detected])].sort(), fromLock: true };
}

export async function skillInstalledInProject(
  projectDir: string,
  skillId: string,
): Promise<boolean> {
  for (const root of projectSkillRoots(projectDir)) {
    try {
      await access(path.join(root, skillId));
      return true;
    } catch {
      continue;
    }
  }
  return false;
}
