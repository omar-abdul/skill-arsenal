import path from "node:path";
import { invalidArguments } from "../domain/errors.js";

/** Project skill directories. Most agents read `.agents/skills`. */
export const agentIds = ["agents", "claude-code", "cursor", "codex", "pi"] as const;

export type AgentId = (typeof agentIds)[number];

export type AgentAdapter = {
  id: AgentId;
  projectSkillRoot: (projectRoot: string) => string;
};

function skillRoot(directory: string): (projectRoot: string) => string {
  return (projectRoot: string) => path.join(projectRoot, directory, "skills");
}

const sharedSkills = skillRoot(".agents");

const adapters: Record<AgentId, AgentAdapter> = {
  agents: { id: "agents", projectSkillRoot: sharedSkills },
  cursor: { id: "cursor", projectSkillRoot: sharedSkills },
  codex: { id: "codex", projectSkillRoot: sharedSkills },
  pi: { id: "pi", projectSkillRoot: sharedSkills },
  "claude-code": { id: "claude-code", projectSkillRoot: skillRoot(".claude") },
};

export function requireAgent(agentId: string): AgentAdapter {
  if (!isAgentId(agentId)) {
    throw invalidArguments(
      `Unsupported agent "${agentId}". Supported agents: ${agentIds.join(", ")}.`,
    );
  }
  return adapters[agentId];
}

export function isAgentId(value: string): value is AgentId {
  return (agentIds as readonly string[]).includes(value);
}

export function dedupeAgents(agentIdsToKeep: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const agentId of agentIdsToKeep) {
    if (seen.has(agentId)) {
      continue;
    }
    seen.add(agentId);
    unique.push(agentId);
  }
  return unique;
}

export function projectSkillRoots(projectDir: string): string[] {
  const roots = new Set<string>();
  for (const adapter of Object.values(adapters)) {
    roots.add(adapter.projectSkillRoot(projectDir));
  }
  return [...roots];
}
