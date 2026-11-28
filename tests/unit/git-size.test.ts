import { mkdtemp, mkdir, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { directoryExceedsBytes } from "../../src/git/size.js";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("counts nested Git files without allocating their full contents", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "arsenal-clone-size-"));
  directories.push(root);
  const nested = path.join(root, "objects", "pack");
  await mkdir(nested, { recursive: true });
  const file = await open(path.join(nested, "large.pack"), "w");
  try {
    await file.truncate(257 * 1024 * 1024);
  } finally {
    await file.close();
  }
  expect(await directoryExceedsBytes(root, 256 * 1024 * 1024)).toBe(true);
  expect(await directoryExceedsBytes(root, 258 * 1024 * 1024)).toBe(false);
});
