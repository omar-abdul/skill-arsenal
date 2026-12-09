import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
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

function* parentDirectories(start: string): Generator<string> {
  let current = path.resolve(start);
  for (;;) {
    yield current;
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
}

const lockFileNames = ["skills-lock.json", ".skill-lock.json"] as const;

async function readNearestLockEntry(
  startPath: string,
  skillId: string,
): Promise<{ entry?: z.infer<typeof skillsLockEntrySchema>; warnings: string[] }> {
  const warnings: string[] = [];
  for (const directory of parentDirectories(startPath)) {
    for (const fileName of lockFileNames) {
      const lockPath = path.join(directory, fileName);
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFile(lockPath, "utf8"));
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
  const userHit = await readNearestLockEntry(input.userSuppliedPath, input.skillId);
  const warnings = [...userHit.warnings];

  let entry = userHit.entry;
  if (entry === undefined) {
    const resolvedHit = await readNearestLockEntry(input.resolvedSkillDirectory, input.skillId);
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
