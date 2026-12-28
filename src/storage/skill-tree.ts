import { constants, type OpenMode } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { isNodeError, rejected } from "../domain/errors.js";
import { skillLimits } from "../security/limits.js";
import { assertInsideRoot, assertPortableSegment } from "../security/paths.js";
import { libraryLayout } from "./home.js";
import { hashSkillFiles } from "./hash.js";

export type SkillFile = {
  relativePath: string;
  bytes: Buffer;
  executable: boolean;
};

const noFollowFlag: OpenMode = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

async function readRegularFile(filePath: string): Promise<Buffer> {
  let handle;
  try {
    handle = await open(filePath, noFollowFlag);
  } catch (error: unknown) {
    if (
      isNodeError(error, "ELOOP") ||
      isNodeError(error, "EPERM") ||
      isNodeError(error, "EINVAL")
    ) {
      throw rejected(`Refusing to read symlink or special file ${filePath}.`);
    }
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw rejected(`Refusing to read non-regular file ${filePath}.`);
    }
    if (info.size > skillLimits.maxFileBytes) {
      throw rejected(`File exceeds the ${skillLimits.maxFileBytes} byte limit: ${filePath}.`);
    }
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

/**
 * Sibling names that differ only by case or Unicode normalization name one file on macOS and
 * Windows, so copying them would silently merge or overwrite content.
 */
function assertNoCollidingNames(names: readonly string[], prefix: string): void {
  const seen = new Map<string, string>();
  for (const name of names) {
    const key = name.normalize("NFC").toLowerCase();
    const previous = seen.get(key);
    if (previous !== undefined) {
      const where = prefix.length === 0 ? "" : ` in ${prefix}`;
      throw rejected(
        `Skill paths "${previous}" and "${name}"${where} collide on case-insensitive filesystems.`,
      );
    }
    seen.set(key, name);
  }
}

export async function readSkillTree(root: string): Promise<SkillFile[]> {
  const files: SkillFile[] = [];
  let totalBytes = 0;

  async function walk(directory: string, prefix: string, depth: number): Promise<void> {
    if (depth > skillLimits.maxDepth) {
      throw rejected(`Skill tree is deeper than ${skillLimits.maxDepth} levels.`);
    }
    const entries = await readdir(directory, { withFileTypes: true });
    assertNoCollidingNames(
      entries
        .filter((entry) => entry.name !== ".git" && entry.name !== "node_modules")
        .map((entry) => entry.name),
      prefix,
    );
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") {
        continue;
      }
      assertPortableSegment(entry.name);
      const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      const fullPath = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw rejected(`Refusing to import symlink ${relativePath}.`);
      }
      if (entry.isDirectory()) {
        await walk(fullPath, relativePath, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        throw rejected(`Refusing to import special file ${relativePath}.`);
      }
      const info = await lstat(fullPath);
      if (info.isSymbolicLink() || !info.isFile()) {
        throw rejected(`Refusing to import special file ${relativePath}.`);
      }
      const bytes = await readRegularFile(fullPath);
      totalBytes += bytes.length;
      if (totalBytes > skillLimits.maxTotalBytes) {
        throw rejected(`Skill exceeds the ${skillLimits.maxTotalBytes} byte limit.`);
      }
      files.push({
        relativePath,
        bytes,
        executable: (info.mode & 0o111) !== 0,
      });
      if (files.length > skillLimits.maxFiles) {
        throw rejected(`Skill exceeds the ${skillLimits.maxFiles} file limit.`);
      }
    }
  }

  await walk(root, "", 0);
  if (!files.some((file) => file.relativePath === "SKILL.md")) {
    throw rejected("Skill is missing SKILL.md.");
  }
  return files;
}

function isPathInsideRoot(root: string, target: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (relative === "") {
    return true;
  }
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

function assertOutsideArsenalLibrary(target: string, arsenalHome: string): void {
  const layout = libraryLayout(arsenalHome);
  if (isPathInsideRoot(layout.home, target)) {
    throw rejected("Refusing to import from inside the Arsenal library.");
  }
}

function assertInsideResolvedSkillRoot(resolvedRoot: string, target: string, label: string): void {
  if (!isPathInsideRoot(resolvedRoot, target)) {
    throw rejected(`Refusing to import path outside skill directory: ${label}.`);
  }
}

/** Read a skill tree from disk, following in-tree file symlinks and rejecting escapes. */
export async function readSkillTreeForInstall(
  walkRoot: string,
  arsenalHome: string,
): Promise<SkillFile[]> {
  const resolvedRoot = await realpath(walkRoot);
  assertOutsideArsenalLibrary(resolvedRoot, arsenalHome);

  const files: SkillFile[] = [];
  let totalBytes = 0;

  async function walk(directory: string, prefix: string, depth: number): Promise<void> {
    if (depth > skillLimits.maxDepth) {
      throw rejected(`Skill tree is deeper than ${skillLimits.maxDepth} levels.`);
    }
    const entries = await readdir(directory, { withFileTypes: true });
    assertNoCollidingNames(
      entries
        .filter((entry) => entry.name !== ".git" && entry.name !== "node_modules")
        .map((entry) => entry.name),
      prefix,
    );
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") {
        continue;
      }
      assertPortableSegment(entry.name);
      const relativePath = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      const fullPath = path.join(directory, entry.name);

      if (entry.isSymbolicLink()) {
        let targetPath: string;
        try {
          targetPath = await realpath(fullPath);
        } catch {
          throw rejected(`Refusing to import symlink ${relativePath}.`);
        }
        assertOutsideArsenalLibrary(targetPath, arsenalHome);
        assertInsideResolvedSkillRoot(resolvedRoot, targetPath, relativePath);
        const targetInfo = await lstat(targetPath);
        if (targetInfo.isDirectory()) {
          throw rejected(`Refusing to import symlink directory ${relativePath}.`);
        }
        if (!targetInfo.isFile()) {
          throw rejected(`Refusing to import special file ${relativePath}.`);
        }
        const bytes = await readRegularFile(targetPath);
        totalBytes += bytes.length;
        if (totalBytes > skillLimits.maxTotalBytes) {
          throw rejected(`Skill exceeds the ${skillLimits.maxTotalBytes} byte limit.`);
        }
        files.push({
          relativePath,
          bytes,
          executable: (targetInfo.mode & 0o111) !== 0,
        });
        if (files.length > skillLimits.maxFiles) {
          throw rejected(`Skill exceeds the ${skillLimits.maxFiles} file limit.`);
        }
        continue;
      }

      if (entry.isDirectory()) {
        await walk(fullPath, relativePath, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        throw rejected(`Refusing to import special file ${relativePath}.`);
      }
      let realFilePath: string;
      try {
        realFilePath = await realpath(fullPath);
      } catch {
        throw rejected(`Refusing to import special file ${relativePath}.`);
      }
      assertOutsideArsenalLibrary(realFilePath, arsenalHome);
      assertInsideResolvedSkillRoot(resolvedRoot, realFilePath, relativePath);
      const info = await lstat(fullPath);
      if (info.isSymbolicLink() || !info.isFile()) {
        throw rejected(`Refusing to import special file ${relativePath}.`);
      }
      const bytes = await readRegularFile(fullPath);
      totalBytes += bytes.length;
      if (totalBytes > skillLimits.maxTotalBytes) {
        throw rejected(`Skill exceeds the ${skillLimits.maxTotalBytes} byte limit.`);
      }
      files.push({
        relativePath,
        bytes,
        executable: (info.mode & 0o111) !== 0,
      });
      if (files.length > skillLimits.maxFiles) {
        throw rejected(`Skill exceeds the ${skillLimits.maxFiles} file limit.`);
      }
    }
  }

  await walk(walkRoot, "", 0);
  if (!files.some((file) => file.relativePath === "SKILL.md")) {
    throw rejected("Skill is missing SKILL.md.");
  }
  return files;
}

export function hashSkillTree(files: readonly SkillFile[]): string {
  return hashSkillFiles(
    files.map((file) => ({ relativePath: file.relativePath, bytes: file.bytes })),
  );
}

export async function writeSkillTree(root: string, files: readonly SkillFile[]): Promise<void> {
  await mkdir(root, { recursive: true });
  for (const file of files) {
    const segments = file.relativePath.split("/");
    const destination = assertInsideRoot(root, path.join(root, ...segments));
    await mkdir(path.dirname(destination), { recursive: true });
    if (file.executable) {
      await writeFile(destination, file.bytes, { mode: 0o755 });
    } else {
      await writeFile(destination, file.bytes);
    }
  }
}

export async function readUtf8File(filePath: string): Promise<string> {
  const bytes = await readRegularFile(filePath);
  return bytes.toString("utf8");
}
