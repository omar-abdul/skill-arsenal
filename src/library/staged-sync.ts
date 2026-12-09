import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isNodeError, rejected } from "../domain/errors.js";
import type { LibraryLayout } from "../storage/home.js";
import { readSkillTree } from "../storage/skill-tree.js";
import type { ScannedSkill } from "./scan.js";

/** Check Git's index blobs against validated disk bytes before a commit or preview. */
export async function verifyStagedLibrary(
  layout: LibraryLayout,
  skills: readonly ScannedSkill[],
  git: (args: string[]) => Promise<string>,
  options: { registryMayBeMissing?: boolean } = {},
): Promise<void> {
  const algorithm = (await git(["rev-parse", "--show-object-format"])).trim();
  if (algorithm !== "sha1" && algorithm !== "sha256") {
    throw rejected("Unsupported Git object format.");
  }
  const expected = new Map<string, string>();
  function add(relativePath: string, bytes: Buffer): void {
    const header = Buffer.from(`blob ${bytes.length}\0`, "utf8");
    expected.set(relativePath, createHash(algorithm).update(header).update(bytes).digest("hex"));
  }
  for (const file of [".gitignore", "library.lock.json", "registry.json", "sources.json"]) {
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(layout.libraryRoot, file));
    } catch (error: unknown) {
      // A preview does not regenerate the catalog, so an absent one is simply not staged.
      if (
        file === "registry.json" &&
        options.registryMayBeMissing === true &&
        isNodeError(error, "ENOENT")
      ) {
        continue;
      }
      throw error;
    }
    add(file, bytes);
  }
  for (const skill of skills) {
    for (const file of await readSkillTree(skill.directory)) {
      add(`skills/${skill.id}/${file.relativePath}`, file.bytes);
    }
  }
  const indexed = (await git(["ls-files", "--stage", "-z"])).split("\0").filter(Boolean);
  if (indexed.length !== expected.size) {
    throw rejected("Git staged a different set of library files. Check ignore rules and filters.");
  }
  for (const entry of indexed) {
    const tab = entry.indexOf("\t");
    const header = entry.slice(0, tab).split(" ");
    const relativePath = entry.slice(tab + 1);
    const mode = header[0];
    const oid = header[1];
    const stage = header[2];
    if (
      tab < 0 ||
      (mode !== "100644" && mode !== "100755") ||
      stage !== "0" ||
      expected.get(relativePath) !== oid
    ) {
      throw rejected(`Git staged unexpected or transformed content: ${relativePath}.`);
    }
    expected.delete(relativePath);
  }
  if (expected.size > 0) {
    throw rejected("Git omitted a validated library file.");
  }
}
