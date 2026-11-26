import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ArsenalError, invalidArguments, isNodeError } from "../domain/errors.js";
import {
  configSchema,
  libraryLockSchema,
  sourcesFileSchema,
  type ArsenalConfig,
  type LibraryLock,
} from "../domain/schemas.js";
import { libraryLayout, type LibraryLayout } from "../storage/home.js";
import { readJsonSchema, writeJsonAtomic } from "../storage/json.js";

const libraryGitignore = `# Machine-local config and cache live outside this directory.
# Do not commit credentials into the personal library.
`;

function isMissing(error: unknown): boolean {
  return error instanceof ArsenalError && error.code === "not_found";
}

export function emptyLibraryLock(): LibraryLock {
  return { schemaVersion: 1, skills: {} };
}

export async function ensureLibrary(home: string): Promise<LibraryLayout> {
  const layout = libraryLayout(home);
  try {
    await readJsonSchema(layout.configPath, configSchema);
  } catch (error: unknown) {
    if (isMissing(error)) {
      throw invalidArguments("Arsenal is not set up. Run `arsenal setup` first.");
    }
    throw error;
  }
  await mkdir(layout.skillsRoot, { recursive: true });
  await mkdir(layout.tmpRoot, { recursive: true });
  return layout;
}

export async function readConfig(home: string): Promise<ArsenalConfig> {
  return readJsonSchema(libraryLayout(home).configPath, configSchema);
}

export async function readLibraryLock(layout: LibraryLayout): Promise<LibraryLock> {
  try {
    return await readJsonSchema(layout.lockfilePath, libraryLockSchema);
  } catch (error: unknown) {
    if (isMissing(error)) {
      return emptyLibraryLock();
    }
    throw error;
  }
}

export async function createLibrary(
  home: string,
  preferredAgents: "pi"[],
): Promise<{ layout: LibraryLayout; created: boolean }> {
  const layout = libraryLayout(home);
  await mkdir(layout.skillsRoot, { recursive: true });
  await mkdir(path.join(layout.cacheRoot, "downloads"), { recursive: true });
  await mkdir(layout.locksRoot, { recursive: true });
  await mkdir(layout.tmpRoot, { recursive: true });

  let created = false;
  try {
    await readJsonSchema(layout.configPath, configSchema);
  } catch (error: unknown) {
    if (!isMissing(error)) {
      throw error;
    }
    const config: ArsenalConfig = {
      schemaVersion: 1,
      preferredAgents,
      defaultSource: "personal",
      syncRemote: "origin",
      installPolicy: "confirm",
    };
    await writeJsonAtomic(layout.configPath, config);
    created = true;
  }

  await writeJsonIfMissing(layout.lockfilePath, libraryLockSchema, emptyLibraryLock());
  await writeJsonIfMissing(layout.sourcesPath, sourcesFileSchema, {
    schemaVersion: 1,
    sources: [],
  });
  try {
    await writeFile(layout.gitignorePath, libraryGitignore, { encoding: "utf8", flag: "wx" });
  } catch (error: unknown) {
    if (!isNodeError(error, "EEXIST")) {
      throw error;
    }
  }
  return { layout, created };
}

async function writeJsonIfMissing<T>(
  filePath: string,
  schema: Parameters<typeof readJsonSchema<T>>[1],
  value: T,
): Promise<void> {
  try {
    await readJsonSchema(filePath, schema);
  } catch (error: unknown) {
    if (!isMissing(error)) {
      throw error;
    }
    await writeJsonAtomic(filePath, value);
  }
}
