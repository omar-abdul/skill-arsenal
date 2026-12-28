import { CommanderError } from "commander";
import { describe, expect, it } from "vitest";
import { run } from "../../src/run.js";
import { ExitCode } from "../../src/domain/exit-codes.js";
import { createProgram, exitCodeForCommanderError, isCommanderError } from "../../src/program.js";

describe("createProgram", () => {
  it("names the executable arsenal and records the package version", () => {
    const program = createProgram("0.1.0");
    expect(program.name()).toBe("arsenal");
    expect(program.version()).toBe("0.1.0");
  });

  it("prints help for --help and exits successfully", () => {
    const program = createProgram("0.1.0");
    let help = "";
    program.configureOutput({
      writeOut: (text) => {
        help += text;
      },
      writeErr: (text) => {
        help += text;
      },
    });

    expect(() => {
      program.parse(["node", "arsenal", "--help"], { from: "user" });
    }).toThrow(CommanderError);

    try {
      program.parse(["node", "arsenal", "--help"], { from: "user" });
    } catch (error: unknown) {
      expect(isCommanderError(error)).toBe(true);
      if (isCommanderError(error)) {
        expect(exitCodeForCommanderError(error)).toBe(ExitCode.success);
      }
    }

    expect(help).toContain("Usage: arsenal");
  });

  it("treats an unknown option as invalid arguments", () => {
    const program = createProgram("0.1.0");
    program.configureOutput({
      writeOut: () => {},
      writeErr: () => {},
    });

    try {
      program.parse(["node", "arsenal", "--not-a-flag"], { from: "user" });
      expect.fail("expected Commander to reject the option");
    } catch (error: unknown) {
      expect(isCommanderError(error)).toBe(true);
      if (isCommanderError(error)) {
        expect(exitCodeForCommanderError(error)).toBe(ExitCode.invalid);
      }
    }
  });

  it("answers usage errors with one JSON failure on stdout in --json mode", async () => {
    const cases: string[][] = [
      ["--json", "bogus"],
      ["--json", "search"],
      ["search", "--json"],
    ];
    for (const args of cases) {
      const io = { out: "", err: "" };
      const code = await run(["node", "arsenal", ...args], {
        cwd: process.cwd(),
        env: {},
        stdout: (text) => {
          io.out += text;
        },
        stderr: (text) => {
          io.err += text;
        },
      });
      expect(code).toBe(ExitCode.invalid);
      expect(JSON.parse(io.out)).toMatchObject({
        schemaVersion: 1,
        ok: false,
        error: { code: "invalid_arguments" },
      });
    }
  });
});
