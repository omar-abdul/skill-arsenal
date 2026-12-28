import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { ExitCode } from "./domain/exit-codes.js";
import { ArsenalError, invalidArguments, unexpected } from "./domain/errors.js";
import { writeFailure } from "./output/present.js";
import { createProgram, exitCodeForCommanderError, isCommanderError } from "./program.js";
import { defaultRuntime, type Runtime } from "./runtime.js";

const packageJsonSchema = z.object({
  version: z.string().min(1),
});

async function readPackageVersion(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url));
  const packagePath = join(here, "..", "package.json");
  const raw: unknown = JSON.parse(await readFile(packagePath, "utf8"));
  return packageJsonSchema.parse(raw).version;
}

/** True when `--json` appears among the options, before any `--` terminator. */
function requestsJson(argv: readonly string[]): boolean {
  for (const argument of argv.slice(2)) {
    if (argument === "--") return false;
    if (argument === "--json") return true;
  }
  return false;
}

export async function run(argv: string[], runtime: Runtime = defaultRuntime()): Promise<number> {
  const program = createProgram(await readPackageVersion(), runtime);
  const previous = process.exitCode;
  process.exitCode = undefined;
  try {
    await program.parseAsync(argv);
    return process.exitCode ?? ExitCode.success;
  } catch (error: unknown) {
    if (error instanceof ArsenalError) {
      return error.exitCode;
    }
    if (isCommanderError(error)) {
      const exitCode = exitCodeForCommanderError(error);
      // Commander has already printed its message to stderr. In JSON mode stdout must still carry
      // exactly one response, so usage errors get the same envelope as command failures.
      if (exitCode !== ExitCode.success && requestsJson(argv)) {
        const message = error.message.replace(/^error: /, "");
        writeFailure(
          runtime,
          true,
          exitCode === ExitCode.invalid ? invalidArguments(message) : unexpected(message),
        );
      }
      return exitCode;
    }
    runtime.stderr(`${error instanceof Error ? error.message : "Unexpected error"}\n`);
    return ExitCode.unexpected;
  } finally {
    process.exitCode = previous;
  }
}
