import type { Runtime } from "../runtime.js";
import { toArsenalError, type ArsenalError } from "../domain/errors.js";

export function writeSuccess(
  runtime: Runtime,
  json: boolean,
  human: string,
  data: unknown,
  warnings: string[],
): void {
  if (json) {
    runtime.stdout(`${JSON.stringify({ schemaVersion: 1, ok: true, data, warnings })}\n`);
    return;
  }
  runtime.stdout(human);
  for (const warning of warnings) {
    runtime.stderr(`warning: ${warning}\n`);
  }
}

export function writeFailure(runtime: Runtime, json: boolean, error: ArsenalError): void {
  if (json) {
    runtime.stdout(
      `${JSON.stringify({
        schemaVersion: 1,
        ok: false,
        error: { code: error.code, message: error.message },
      })}\n`,
    );
    return;
  }
  runtime.stderr(`${error.message}\n`);
}

export async function executeCommand(
  runtime: Runtime,
  json: boolean,
  action: () => Promise<{ human: string; data: unknown; warnings: string[] }>,
): Promise<void> {
  try {
    const result = await action();
    writeSuccess(runtime, json, result.human, result.data, result.warnings);
  } catch (error: unknown) {
    const arsenal = toArsenalError(error);
    writeFailure(runtime, json, arsenal);
    throw arsenal;
  }
}
