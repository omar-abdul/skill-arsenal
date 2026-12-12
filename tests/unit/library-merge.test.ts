import { describe, expect, it } from "vitest";
import { mergeKeyed } from "../../src/domain/library-merge.js";

const map = (entries: Record<string, string>): Map<string, string> =>
  new Map(Object.entries(entries));

describe("three-way library merge", () => {
  it("takes whichever side changed an entry and keeps additions from both", () => {
    const result = mergeKeyed({
      base: map({ kept: "1", edited: "1", removed: "1" }),
      local: map({ kept: "1", edited: "1", removed: "1", mine: "x" }),
      remote: map({ kept: "1", edited: "2", theirs: "y" }),
    });
    expect(Object.fromEntries(result.merged)).toEqual({
      kept: "1",
      edited: "2",
      mine: "x",
      theirs: "y",
    });
    expect(result.conflicts).toEqual([]);
  });

  it("treats identical changes as agreement", () => {
    const result = mergeKeyed({
      base: map({ a: "1" }),
      local: map({ a: "2", b: "new" }),
      remote: map({ a: "2", b: "new" }),
    });
    expect(Object.fromEntries(result.merged)).toEqual({ a: "2", b: "new" });
    expect(result.conflicts).toEqual([]);
  });

  it("without a common base, keeps everything and conflicts only on differing duplicates", () => {
    const result = mergeKeyed({
      base: new Map(),
      local: map({ shared: "same", clash: "local", mine: "x" }),
      remote: map({ shared: "same", clash: "remote", theirs: "y" }),
    });
    expect(result.conflicts).toEqual(["clash"]);
    expect([...result.merged.keys()]).toEqual(["clash", "mine", "shared", "theirs"]);
  });

  it("reports edit/delete and edit/edit conflicts and settles them by preference", () => {
    const input = {
      base: map({ deleted: "1", both: "1" }),
      local: map({ deleted: "2", both: "local" }),
      remote: map({ both: "remote" }),
    };
    expect(mergeKeyed(input).conflicts).toEqual(["both", "deleted"]);
    expect(Object.fromEntries(mergeKeyed({ ...input, prefer: "local" }).merged)).toEqual({
      deleted: "2",
      both: "local",
    });
    expect(Object.fromEntries(mergeKeyed({ ...input, prefer: "remote" }).merged)).toEqual({
      both: "remote",
    });
  });

  it("compares structured records by value", () => {
    const result = mergeKeyed({
      base: new Map(),
      local: new Map([["s", { source: { kind: "local" }, contentHash: "h" }]]),
      remote: new Map([["s", { contentHash: "h", source: { kind: "local" } }]]),
    });
    expect(result.conflicts).toEqual([]);
  });
});
