import path from "node:path";
import { describe, expect, it } from "vitest";
import { ArsenalError } from "../../src/domain/errors.js";
import { assertInsideRoot, assertPortableRelative } from "../../src/security/paths.js";

describe("portable paths", () => {
  it("rejects parent segments and absolute paths", () => {
    expect(() => assertPortableRelative("../secret")).toThrow(ArsenalError);
    expect(() => assertPortableRelative("/etc/passwd")).toThrow(ArsenalError);
    expect(() => assertPortableRelative("C:\\Windows")).toThrow(ArsenalError);
    expect(assertPortableRelative("skills\\sveltekit")).toBe("skills/sveltekit");
  });

  it("rejects a target outside the root", () => {
    const root = path.resolve("/tmp/arsenal-root");
    expect(() => assertInsideRoot(root, path.resolve("/tmp/other"))).toThrow(ArsenalError);
    expect(assertInsideRoot(root, path.join(root, "skills", "pi"))).toBe(
      path.join(root, "skills", "pi"),
    );
  });
});
