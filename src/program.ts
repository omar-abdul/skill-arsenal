import { Command, CommanderError } from "commander";
import { registerCommands } from "./commands/register.js";
import { ExitCode } from "./domain/exit-codes.js";
import { defaultRuntime, type Runtime } from "./runtime.js";

const invalidArgumentCodes = new Set([
  "commander.unknownCommand",
  "commander.invalidArgument",
  "commander.excessArguments",
  "commander.missingArgument",
  "commander.optionMissingArgument",
  "commander.unknownOption",
]);

export function createProgram(version: string, runtime: Runtime = defaultRuntime()): Command {
  const program = new Command();
  program
    .name("arsenal")
    .description("Local-first skill manager for AI coding agents")
    .version(version);
  program.exitOverride();
  program.configureOutput({
    writeOut: (text) => {
      runtime.stdout(text);
    },
    writeErr: (text) => {
      runtime.stderr(text);
    },
  });
  program.option("--json", "Print one JSON object to stdout");
  program.option("--non-interactive", "Fail instead of prompting");
  program.option("--project-dir <path>", "Project directory");
  program.option(
    "--agent <id>",
    "Agent id. Repeat to target more than one agent.",
    (value: string, previous: string[]) => {
      const agents = previous ?? [];
      agents.push(value);
      return agents;
    },
  );
  registerCommands(program, runtime);
  program.action(() => {
    program.outputHelp();
  });
  return program;
}

export function isCommanderError(error: unknown): error is CommanderError {
  return error instanceof CommanderError;
}

/** Map Commander failures onto the Arsenal exit-code contract. */
export function exitCodeForCommanderError(error: CommanderError): number {
  if (error.exitCode === 0) {
    return ExitCode.success;
  }
  if (invalidArgumentCodes.has(error.code)) {
    return ExitCode.invalid;
  }
  return ExitCode.unexpected;
}
