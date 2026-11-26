import { describe, expect, it } from "vitest";
import { ArsenalError } from "../../src/domain/errors.js";
import { parseSkillDocument } from "../../src/library/frontmatter.js";

describe("parseSkillDocument", () => {
  it("reads name, description, and tags from frontmatter", () => {
    const document = parseSkillDocument(
      "---\r\nname: sveltekit\r\ndescription: SvelteKit conventions\r\ntags:\r\n  - typescript\r\nlicense: MIT\r\n---\r\n\r\n# Body\r\n",
    );
    expect(document).toEqual({
      id: "sveltekit",
      description: "SvelteKit conventions",
      tags: ["typescript"],
      license: "MIT",
    });
  });

  it("rejects a skill id with path characters", () => {
    expect(() => parseSkillDocument("---\nname: ../secret\ndescription: no\n---\n")).toThrow(
      ArsenalError,
    );
  });
});
