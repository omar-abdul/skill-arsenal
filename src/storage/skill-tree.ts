import { constants, type OpenMode } from "node:fs";
import { lstat, mkdir, open, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { isNodeError, rejected } from "../domain/errors.js";
import { skillLimits } from "../security/limits.js";
import { assertInsideRoot, assertPortableSegment } from "../security/paths.js";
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

export async function readSkillTree(root: string): Promise<SkillFile[]> {
  const files: SkillFile[] = [];
  let totalBytes = 0;

  async function walk(directory: string, prefix: string, depth: number): Promise<void> {
    if (depth > skillLimits.maxDepth) {
      throw rejected(`Skill tree is deeper than ${skillLimits.maxDepth} levels.`);
    }
    const entries = await readdir(directory, { withFileTypes: true });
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
