import { describe, expect, it } from "vitest";
import { agentIds } from "../../src/agents/adapters.js";
import { agentsBlockText } from "../../src/templates/agents-block.js";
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

  it("names every supported agent id and only asks for skills the task needs", () => {
    for (const runner of ["npx", "local"] as const) {
      const markdown = skillFinderMarkdown(runner);
      for (const agentId of agentIds) {
        expect(markdown).toContain(`\`${agentId}\``);
      }
      expect(markdown).toContain("--agent <agent-id>");
      expect(markdown).not.toContain("could use one");
      expect(agentsBlockText(runner)).not.toContain("could use one");
    }
  });
});
