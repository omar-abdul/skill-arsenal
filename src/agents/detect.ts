import { lstat } from "node:fs/promises";
import path from "node:path";
import { isNodeError } from "../domain/errors.js";
import { isAgentId, type AgentId } from "./adapters.js";

const projectMarkers: { id: AgentId; directory: string }[] = [
  { id: "claude-code", directory: ".claude" },
  { id: "cursor", directory: ".cursor" },
  { id: "codex", directory: ".codex" },
  { id: "pi", directory: ".pi" },
];

function namedAgent(env: NodeJS.ProcessEnv): AgentId | null {
  const raw = env["AI_AGENT"]?.trim().toLowerCase();
  if (raw !== undefined && isAgentId(raw)) {
    return raw;
  }
  return null;
}

/** The coding agent indicated by its own environment variables, when one is unambiguous. */
export function detectAgentFromEnvironment(env: NodeJS.ProcessEnv): AgentId | null {
  const named = namedAgent(env);
  if (named !== null) {
    return named;
  }
  if (
    env["CURSOR_TRACE_ID"] !== undefined ||
    env["CURSOR_AGENT"] !== undefined ||
    env["CURSOR_EXTENSION_HOST_ROLE"] === "agent-exec"
  ) {
    return "cursor";
  }
  if (
    env["CODEX_SANDBOX"] !== undefined ||
    env["CODEX_CI"] !== undefined ||
    env["CODEX_THREAD_ID"] !== undefined
  ) {
    return "codex";
  }
  if (env["CLAUDECODE"] !== undefined || env["CLAUDE_CODE"] !== undefined) {
    return "claude-code";
  }
  return null;
}

async function markerExists(projectDir: string, directory: string): Promise<boolean> {
  try {
    const info = await lstat(path.join(projectDir, directory));
    return info.isDirectory() && !info.isSymbolicLink();
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return false;
    }
    throw error;
  }
}

/** A single project marker. Several markers are not a guess. */
export async function detectAgentFromProject(projectDir: string): Promise<AgentId | null> {
  const found: AgentId[] = [];
  for (const marker of projectMarkers) {
    if (await markerExists(projectDir, marker.directory)) {
      found.push(marker.id);
    }
  }
  return found.length === 1 ? (found[0] ?? null) : null;
}
