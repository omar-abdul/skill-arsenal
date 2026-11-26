import { createHash } from "node:crypto";

export type HashInput = {
  relativePath: string;
  bytes: Buffer;
};

/**
 * Content hash over sorted relative paths and file bytes.
 * Length prefixes keep path and body boundaries unambiguous.
 * Executable mode is excluded so Windows and Unix copies hash the same.
 */
export function hashSkillFiles(files: readonly HashInput[]): string {
  const hash = createHash("sha256");
  const sorted = [...files].sort((left, right) =>
    left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0,
  );
  for (const file of sorted) {
    const pathBytes = Buffer.from(file.relativePath, "utf8");
    const pathLength = Buffer.alloc(4);
    pathLength.writeUInt32BE(pathBytes.length);
    const bodyLength = Buffer.alloc(4);
    bodyLength.writeUInt32BE(file.bytes.length);
    hash.update(pathLength);
    hash.update(pathBytes);
    hash.update(bodyLength);
    hash.update(file.bytes);
  }
  return `sha256:${hash.digest("hex")}`;
}
