import { access } from "node:fs/promises";
import path from "node:path";
import { dedupeAgents, requireAgent } from "../agents/adapters.js";
import { ArsenalError } from "../domain/errors.js";
import { readConfig } from "../library/store.js";

export async function resolveAgentIds(
  home: string,
  explicit: readonly string[],
): Promise<string[]> {
  const unique = dedupeAgents(explicit);
  if (unique.length > 0) {
    return unique.map((agentId) => requireAgent(agentId).id);
  }
  try {
    const config = await readConfig(home);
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
  // Pi is the only adapter, so an omitted --agent is not a choice to interrupt.
  return ["pi"];
}

export async function skillInstalledInProject(
  projectDir: string,
  skillId: string,
): Promise<boolean> {
  const destination = path.join(requireAgent("pi").projectSkillRoot(projectDir), skillId);
  try {
    await access(destination);
    return true;
  } catch {
    return false;
  }
}
