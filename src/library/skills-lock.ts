import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { isNodeError } from "../domain/errors.js";
import type { LibrarySkillRecord } from "../domain/schemas.js";

type GitSource = Extract<LibrarySkillRecord["source"], { kind: "git" }>;
import { assertGitRef, gitCloneUrl } from "../git/source.js";
import { assertPortableRelative } from "../security/paths.js";

const skillsLockEntrySchema = z
  .object({
    source: z.string().optional(),
    sourceType: z.string().optional(),
    sourceUrl: z.string().optional(),
    ref: z.string().optional(),
    commit: z.string().optional(),
    skillPath: z.string().optional(),
  })
  .passthrough();

const skillsLockSchema = z
  .object({
    version: z.number(),
    skills: z.record(z.string(), skillsLockEntrySchema),
  })
  .passthrough();

const commitPattern = /^[0-9a-f]{7,40}$/i;

async function isRepositoryRoot(directory: string): Promise<boolean> {
  try {
    await lstat(path.join(directory, ".git"));
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT") || isNodeError(error, "ENOTDIR")) {
      return false;
    }
    throw error;
  }
}

/**
 * The start directory and its parents, up to and including the enclosing Git repository root or
 * the user's home directory. A lockfile further up belongs to an unrelated tree and must not
 * supply provenance.
 */
async function* lockSearchDirectories(start: string): AsyncGenerator<string> {
  const home = path.resolve(homedir());
  let current = path.resolve(start);
  for (;;) {
    yield current;
    if (current === home || (await isRepositoryRoot(current))) {
      return;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return;
    }
    current = parent;
  }
}

const lockFileNames = ["skills-lock.json", ".skill-lock.json"] as const;

async function readLockText(lockPath: string): Promise<string | null> {
  try {
    return await readFile(lockPath, "utf8");
  } catch (error: unknown) {
    if (
      isNodeError(error, "ENOENT") ||
      isNodeError(error, "ENOTDIR") ||
      isNodeError(error, "EISDIR")
    ) {
      return null;
    }
    throw error;
  }
}

/**
 * `examined` holds the real paths of lockfiles already read. The typed path and the resolved path
 * often reach the same file under different spellings (macOS /var and /private/var, Windows short
 * names), and each file must be read and reported once.
 */
async function readNearestLockEntry(
  startPath: string,
  skillId: string,
  examined: Set<string>,
): Promise<{ entry?: z.infer<typeof skillsLockEntrySchema>; warnings: string[] }> {
  const warnings: string[] = [];
  for await (const directory of lockSearchDirectories(startPath)) {
    for (const fileName of lockFileNames) {
      const lockPath = path.join(directory, fileName);
      const text = await readLockText(lockPath);
      if (text === null) {
        continue;
      }
      const realLockPath = await realpath(lockPath);
      if (examined.has(realLockPath)) {
        continue;
      }
      examined.add(realLockPath);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        warnings.push(`Ignored malformed ${fileName} at ${lockPath}.`);
        continue;
      }
      const validated = skillsLockSchema.safeParse(parsed);
      if (!validated.success) {
        warnings.push(`Ignored malformed ${fileName} at ${lockPath}.`);
        continue;
      }
      const entry = validated.data.skills[skillId];
      if (entry === undefined) {
        continue;
      }
      return { entry, warnings };
    }
  }
  return { warnings };
}

function resolveGitUrl(entry: z.infer<typeof skillsLockEntrySchema>): string | null {
  if (entry.sourceUrl !== undefined && entry.sourceUrl.trim() !== "") {
    try {
      const url = gitCloneUrl(entry.sourceUrl);
      if (url !== null) {
        return url;
      }
    } catch {
      return null;
    }
  }

  if (
    entry.sourceType?.toLowerCase() === "github" &&
    entry.source !== undefined &&
    entry.source.trim() !== ""
  ) {
    const parts = entry.source.split("/");
    if (parts.length === 2) {
      try {
        return gitCloneUrl(`${parts[0]}/${parts[1]}`);
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Skills lockfiles may name the SKILL.md file; Arsenal provenance records the skill directory.
 * A SKILL.md at the repository root means the skill is the whole repository, so no path.
 */
function skillDirectoryPath(portablePath: string): string | undefined {
  const segments = portablePath.split("/");
  if (segments.at(-1)?.toLowerCase() !== "skill.md") {
    return portablePath;
  }
  return segments.length === 1 ? undefined : segments.slice(0, -1).join("/");
}

function mapEntryToGitSource(entry: z.infer<typeof skillsLockEntrySchema>): GitSource | null {
  const url = resolveGitUrl(entry);
  if (url === null) {
    return null;
  }

  let skillPath: string | undefined;
  if (entry.skillPath !== undefined && entry.skillPath.trim() !== "") {
    try {
      skillPath = skillDirectoryPath(assertPortableRelative(entry.skillPath));
    } catch {
      return null;
    }
  }

  let ref: string | undefined;
  if (entry.ref !== undefined && entry.ref.trim() !== "") {
    try {
      ref = assertGitRef(entry.ref);
    } catch {
      return null;
    }
  }

  let revision: string | undefined;
  if (entry.commit !== undefined && entry.commit.trim() !== "") {
    if (!commitPattern.test(entry.commit)) {
      return null;
    }
    revision = entry.commit.toLowerCase();
  }

  const source: GitSource = { kind: "git", url };
  if (skillPath !== undefined) {
    source.path = skillPath;
  }
  if (ref !== undefined) {
    source.ref = ref;
  }
  if (revision !== undefined) {
    source.revision = revision;
  }
  return source;
}

export async function resolveSkillsLockProvenance(input: {
  userSuppliedPath: string;
  resolvedSkillDirectory: string;
  skillId: string;
}): Promise<{ source: GitSource | null; warnings: string[] }> {
  const examined = new Set<string>();
  const userHit = await readNearestLockEntry(input.userSuppliedPath, input.skillId, examined);
  const warnings = [...userHit.warnings];

  let entry = userHit.entry;
  if (entry === undefined) {
    const resolvedHit = await readNearestLockEntry(
      input.resolvedSkillDirectory,
      input.skillId,
      examined,
    );
    warnings.push(...resolvedHit.warnings);
    entry = resolvedHit.entry;
  }

  if (entry === undefined) {
    return { source: null, warnings };
  }

  const mapped = mapEntryToGitSource(entry);
  if (mapped === null) {
    warnings.push(`Skills lock entry for ${input.skillId} could not be mapped to a Git source.`);
    return { source: null, warnings };
  }

  return { source: mapped, warnings };
}
