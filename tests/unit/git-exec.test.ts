import { describe, expect, it } from "vitest";
import { ArsenalError } from "../../src/domain/errors.js";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { runGit } from "../../src/git/exec.js";

describe("runGit", () => {
  it("reports output overflow as a size rejection rather than a network failure", async () => {
    const error: unknown = await runGit(["--version"], { timeoutMs: 30_000, maxOutputBytes: 4 })
      .then(() => undefined)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ArsenalError);
    expect(error).toMatchObject({
      code: "rejected",
      exitCode: ExitCode.rejected,
      message: expect.stringContaining("Git output exceeded") as unknown,
    });
  });
});
