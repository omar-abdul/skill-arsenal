import { describe, expect, it } from "vitest";
import { classifyDrift } from "../../src/project/drift.js";

describe("classifyDrift", () => {
  it("reports outdated only when the project copy still matches its lock", () => {
    expect(
      classifyDrift({ onDiskHash: "sha256:aa", lockHash: "sha256:aa", globalHash: "sha256:bb" }),
    ).toBe("outdated");
    expect(
      classifyDrift({ onDiskHash: "sha256:cc", lockHash: "sha256:aa", globalHash: "sha256:bb" }),
    ).toBe("modified");
    expect(classifyDrift({ onDiskHash: null, lockHash: "sha256:aa", globalHash: null })).toBe(
      "missing",
    );
    expect(classifyDrift({ onDiskHash: "sha256:aa", lockHash: null, globalHash: "sha256:aa" })).toBe(
      "unmanaged",
    );
  });
});
