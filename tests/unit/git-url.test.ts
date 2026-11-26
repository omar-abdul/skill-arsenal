import { describe, expect, it } from "vitest";
import { ArsenalError } from "../../src/domain/errors.js";
import { gitCloneUrl } from "../../src/git/source.js";

describe("gitCloneUrl", () => {
  it("accepts https, ssh, file, and host shorthand", () => {
    expect(gitCloneUrl("https://github.com/example/skills.git")).toBe(
      "https://github.com/example/skills.git",
    );
    expect(gitCloneUrl("git@github.com:example/skills.git")).toBe(
      "git@github.com:example/skills.git",
    );
    expect(gitCloneUrl("github.com/example/skills")).toBe("https://github.com/example/skills");
    expect(gitCloneUrl("vercel-labs/agent-skills")).toBe(
      "https://github.com/vercel-labs/agent-skills",
    );
    expect(gitCloneUrl("file:///tmp/skills")).toBe("file:///tmp/skills");
  });

  it("leaves local directories to the file installer", () => {
    expect(gitCloneUrl("./skills/sveltekit")).toBeNull();
    expect(gitCloneUrl("/tmp/skills")).toBeNull();
  });

  it("rejects credentials and cleartext protocols", () => {
    expect(() => gitCloneUrl("https://user:token@github.com/example/skills.git")).toThrow(
      ArsenalError,
    );
    expect(() => gitCloneUrl("http://github.com/example/skills.git")).toThrow(ArsenalError);
    expect(() => gitCloneUrl("git://github.com/example/skills.git")).toThrow(ArsenalError);
  });
});
