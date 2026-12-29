import { describe, expect, it } from "vitest";
import { redactRemoteUrl } from "../../src/git/source.js";

describe("redactRemoteUrl", () => {
  it.each([
    "git@github.com:me/skills.git",
    "ssh://git@github.com/me/skills.git",
    "https://github.com/me/skills",
    "/srv/a@b/skills.git",
    "C:\\Users\\me\\skills.git",
  ])("keeps %s", (value) => {
    expect(redactRemoteUrl(value)).toBe(value);
  });

  it.each([
    ["secret@host:me/skills.git", "***@host:me/skills.git"],
    ["user:secret@host:me/skills.git", "***@host:me/skills.git"],
    ["ssh://secret@host/me/skills.git", "ssh://***@host/me/skills.git"],
    ["https://host/me/skills.git#secret", "https://host/me/skills.git"],
    ["ext::sh -c secret", "ext::***"],
    ["https://secret@[bad", "***"],
  ])("masks %s", (value, expected) => {
    expect(redactRemoteUrl(value)).toBe(expected);
  });
});
