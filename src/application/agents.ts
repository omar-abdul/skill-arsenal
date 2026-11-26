import { access } from "node:fs/promises";
import path from "node:path";
import {
  dedupeAgents,
  projectSkillRoots,
  requireAgent,
  type AgentId,
} from "../agents/adapters.js";
import { detectAgentFromEnvironment, detectAgentFromProject } from "../agents/detect.js";
import { ArsenalError } from "../domain/errors.js";
import { readConfig } from "../library/store.js";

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
