import { describe, expect, it } from "vitest";
import { cloneTimeoutMsForUrl } from "../../src/git/clone.js";

describe("cloneTimeoutMsForUrl", () => {
  it("uses a short limit for file URLs and a longer limit for remotes", () => {
    expect(cloneTimeoutMsForUrl("file:///tmp/skills")).toBe(60_000);
    expect(cloneTimeoutMsForUrl("https://github.com/example/skills.git")).toBe(300_000);
    expect(cloneTimeoutMsForUrl("git@github.com:example/skills.git")).toBe(300_000);
  });
});
