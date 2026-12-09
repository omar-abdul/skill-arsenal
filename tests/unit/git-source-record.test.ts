import { describe, expect, it } from "vitest";
import { librarySourceForGit } from "../../src/application/install-git.js";
import { sourceForProject } from "../../src/project/source.js";

const revision = "0123456789abcdef0123456789abcdef01234567";

describe("Git install provenance", () => {
  it("records a portable Git URL with its path, ref and revision", () => {
    expect(
      librarySourceForGit({
        url: "https://github.com/example/skills.git",
        path: "skills/demo",
        ref: "main",
        revision,
      }),
    ).toEqual({
      kind: "git",
      url: "https://github.com/example/skills.git",
      path: "skills/demo",
      ref: "main",
      revision,
    });
  });

  it("records a file:// install as a local copy", () => {
    expect(
      librarySourceForGit({ url: "FILE:///home/someone/skills", ref: "main", revision }),
    ).toEqual({ kind: "local" });
  });

  it("never copies a file:// URL recorded by an older library into a project lock", () => {
    expect(
      sourceForProject({
        source: { kind: "git", url: "file:///home/someone/skills", ref: "main", revision },
        contentHash: `sha256:${"0".repeat(64)}`,
      }),
    ).toEqual({ kind: "local" });
  });
});
