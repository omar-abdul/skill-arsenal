import { lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { conflict, isNodeError, rejected } from "../domain/errors.js";
import {
  agentsBlockEndMarker,
  agentsBlockStartMarker,
  agentsBlockText,
} from "../templates/agents-block.js";
import type { FinderRunner } from "../templates/skill-finder.js";

export type AgentsMdStatus = "installed" | "unchanged";

export async function syncProjectAgentsMd(input: {
  projectDir: string;
  runner: FinderRunner;
  replace: boolean;
}): Promise<AgentsMdStatus> {
  const agentsPath = path.join(input.projectDir, "AGENTS.md");
  const expected = agentsBlockText(input.runner);

  let info;
  try {
    info = await lstat(agentsPath);
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      await writeFile(agentsPath, `${expected}\n`, "utf8");
      return "installed";
    }
    throw error;
  }

  if (info.isSymbolicLink()) {
    throw rejected("AGENTS.md must not be a symlink.");
  }
  if (!info.isFile()) {
    throw rejected("AGENTS.md must be a regular file.");
  }

  const content = await readFile(agentsPath, "utf8");
  const startIdx = content.indexOf(agentsBlockStartMarker);
  const endIdx = content.indexOf(agentsBlockEndMarker);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    const separator = content.length === 0 ? "" : content.endsWith("\n") ? "" : "\n";
    await writeFile(agentsPath, `${content}${separator}${expected}\n`, "utf8");
    return "installed";
  }

  const blockEnd = endIdx + agentsBlockEndMarker.length;
  const currentBlock = content.slice(startIdx, blockEnd);

  if (currentBlock === expected) {
    return "unchanged";
  }

  if (!input.replace) {
    throw conflict(
      "Project AGENTS.md Arsenal block differs from the bundled copy: it was edited, or an earlier Arsenal release wrote it. Review it, then pass --replace to refresh it.",
    );
  }

  await writeFile(
    agentsPath,
    `${content.slice(0, startIdx)}${expected}${content.slice(blockEnd)}`,
    "utf8",
  );
  return "installed";
}
