import { describe, expect, it } from "vitest";
import { skillFinderMarkdown } from "../../src/templates/skill-finder.js";

describe("Skill Finder CLI runner", () => {
  it("runs the latest published CLI through npx and tells the agent to read the registry", () => {
    const markdown = skillFinderMarkdown("npx");
    expect(markdown).toContain("check the Arsenal registry");
    expect(markdown).toContain("npx --yes skill-arsenal@latest list --json");
    expect(markdown).toContain("npx --yes skill-arsenal@latest get <skill-id>");
    expect(markdown).not.toMatch(/skill-arsenal@\d/);
    expect(markdown).toContain("Do not substitute a different package");
    expect(markdown).toContain("package cannot be reached offline");
  });

  it("never suggests npx in local-only mode", () => {
    const markdown = skillFinderMarkdown("local");
    expect(markdown).toContain("`arsenal list --json --non-interactive`");
    expect(markdown).not.toContain("npx");
  });
});
