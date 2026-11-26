import path from "node:path";
import { invalidArguments } from "../domain/errors.js";

export type AgentAdapter = {
  id: "pi";
  projectSkillRoot: (projectRoot: string) => string;
};

const piAdapter: AgentAdapter = {
  id: "pi",
  projectSkillRoot(projectRoot: string): string {
    return path.join(projectRoot, ".pi", "skills");
  },
};

const adapters: Record<string, AgentAdapter> = {
  pi: piAdapter,
};

export function requireAgent(agentId: string): AgentAdapter {
  const adapter = adapters[agentId];
  if (adapter === undefined) {
    throw invalidArguments(`Unsupported agent "${agentId}". Supported agents: pi.`);
  }
  return adapter;
}

export function dedupeAgents(agentIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const agentId of agentIds) {
    if (seen.has(agentId)) {
      continue;
    }
    seen.add(agentId);
    unique.push(agentId);
  }
  return unique;
}
