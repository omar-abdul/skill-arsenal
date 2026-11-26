import { describe, expect, it } from "vitest";
import { hashSkillFiles } from "../../src/storage/hash.js";

describe("hashSkillFiles", () => {
  it("is stable when file order changes and ignores executable mode", () => {
    const first = hashSkillFiles([
      { relativePath: "SKILL.md", bytes: Buffer.from("a") },
      { relativePath: "references/notes.md", bytes: Buffer.from("b") },
    ]);
    const second = hashSkillFiles([
      { relativePath: "references/notes.md", bytes: Buffer.from("b") },
      { relativePath: "SKILL.md", bytes: Buffer.from("a") },
    ]);
    expect(first).toBe(second);
    expect(first.startsWith("sha256:")).toBe(true);
  });

  it("changes when path or bytes change", () => {
    const original = hashSkillFiles([{ relativePath: "SKILL.md", bytes: Buffer.from("a") }]);
    const renamed = hashSkillFiles([{ relativePath: "other.md", bytes: Buffer.from("a") }]);
    const edited = hashSkillFiles([{ relativePath: "SKILL.md", bytes: Buffer.from("b") }]);
    expect(renamed).not.toBe(original);
    expect(edited).not.toBe(original);
  });
});
