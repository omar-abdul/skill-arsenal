import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { ExitCode } from "./domain/exit-codes.js";
import { ArsenalError } from "./domain/errors.js";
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
      return exitCodeForCommanderError(error);
    }
    runtime.stderr(`${error instanceof Error ? error.message : "Unexpected error"}\n`);
    return ExitCode.unexpected;
  } finally {
    process.exitCode = previous;
  }
}
