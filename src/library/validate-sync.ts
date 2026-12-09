import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { conflict, rejected } from "../domain/errors.js";
import { assertSkillId } from "../domain/skill-id.js";
import { sourcesFileSchema } from "../domain/schemas.js";
import { assertGitRef, gitCloneUrl } from "../git/source.js";
import { assertPortableRelative } from "../security/paths.js";
import { skillLimits } from "../security/limits.js";
import type { LibraryLayout } from "../storage/home.js";
import { readJsonSchema } from "../storage/json.js";
import { readLibraryLock } from "./store.js";
import { scanSkillDirectory, type ScannedSkill } from "./scan.js";

const allowedRoot = new Set([
  ".git",
  ".gitignore",
  "skills",
  "registry.json",
  "library.lock.json",
  "sources.json",
]);

/** No omitted files may hide in a published skill tree. Imports may ignore these directories, sync cannot. */
async function rejectExcludedTrees(root: string, depth = 0): Promise<void> {
  if (depth > skillLimits.maxDepth) {
    throw rejected("Skill tree is too deep to synchronize.");
  }
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".gitattributes") {
      throw rejected(`Skill contains an excluded directory: ${entry.name}.`);
    }
    if (entry.isDirectory()) {
      await rejectExcludedTrees(path.join(root, entry.name), depth + 1);
    }
  }
}

export async function validateLibraryForSync(layout: LibraryLayout): Promise<ScannedSkill[]> {
  const entries = await readdir(layout.libraryRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (!allowedRoot.has(entry.name)) {
      throw rejected(
        `Unexpected file in the personal library: ${entry.name}. Move it before sync.`,
      );
    }
    if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) {
      throw rejected(`Unsupported library entry: ${entry.name}.`);
    }
    if ((entry.name === "skills" || entry.name === ".git") && !entry.isDirectory()) {
      throw rejected(`Library ${entry.name} must be a directory.`);
    }
    if (entry.name !== "skills" && entry.name !== ".git" && !entry.isFile()) {
      throw rejected(`Library ${entry.name} must be a file.`);
    }
  }
  const lock = await readLibraryLock(layout);
  const sources = await readJsonSchema(layout.sourcesPath, sourcesFileSchema);
  const ids = new Set<string>();
  for (const source of sources.sources) {
    if (!/^[a-z][a-z0-9-]*$/.test(source.id) || ids.has(source.id)) {
      throw rejected("Source IDs must be unique lowercase slugs.");
    }
    ids.add(source.id);
    const url = gitCloneUrl(source.url);
    if (url === null || url.startsWith("file:")) {
      throw rejected("Source URL is not a portable, supported Git URL.");
    }
    assertGitRef(source.ref);
  }
  for (const [id, record] of Object.entries(lock.skills)) {
    assertSkillId(id);
    if (record.source.kind === "git") {
      const url = gitCloneUrl(record.source.url);
      if (url !== null && url.startsWith("file:")) {
        throw rejected(
          `Skill ${id} was installed from a file:// URL that only exists on this machine. Run arsenal install with its folder path to record it as a local copy, or arsenal uninstall ${id}.`,
        );
      }
      if (url === null) {
        throw rejected(`Skill ${id} has a non-portable or unsafe Git source URL.`);
      }
      if (record.source.path !== undefined) {
        assertPortableRelative(record.source.path);
      }
      if (record.source.ref !== undefined) {
        assertGitRef(record.source.ref);
      }
    }
  }
  const skillEntries = await readdir(layout.skillsRoot, { withFileTypes: true });
  if (skillEntries.length > skillLimits.maxCatalogEntries) {
    throw rejected("Too many skills to synchronize.");
  }
  const seen = new Set<string>();
  for (const entry of skillEntries) {
    assertSkillId(entry.name);
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw rejected(`Skill ${entry.name} is not a regular directory.`);
    }
    const folded = entry.name.toLowerCase();
    if (seen.has(folded)) {
      throw conflict(`Colliding skill id: ${entry.name}.`);
    }
    seen.add(folded);
    await rejectExcludedTrees(path.join(layout.skillsRoot, entry.name));
  }
  const scanned = await scanSkillDirectory(layout.skillsRoot);
  if (scanned.warnings.length > 0 || scanned.skills.length !== Object.keys(lock.skills).length) {
    throw rejected(
      "Library contains invalid, missing, or unrecorded skills. Fix them before sync.",
    );
  }
  for (const skill of scanned.skills) {
    const record = lock.skills[skill.id];
    if (record === undefined || record.contentHash !== skill.contentHash) {
      throw conflict(`Skill ${skill.id} differs from library.lock.json. Reconcile it before sync.`);
    }
    if (record.license !== undefined && record.license !== skill.license) {
      throw conflict(`Skill ${skill.id} has a license different from library.lock.json.`);
    }
  }
  // Guard metadata against a symlink substituted after readdir.
  for (const file of [layout.lockfilePath, layout.sourcesPath, layout.gitignorePath]) {
    if (!(await lstat(file)).isFile()) {
      throw rejected("Library metadata must be regular files.");
    }
  }
  return scanned.skills;
}
