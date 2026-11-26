import { ZodError } from "zod";
import { ExitCode } from "./exit-codes.js";

export class ArsenalError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;

  constructor(code: string, message: string, exitCode: ExitCode) {
    super(message);
    this.name = "ArsenalError";
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function invalidArguments(message: string): ArsenalError {
  return new ArsenalError("invalid_arguments", message, ExitCode.invalid);
}

export function notFound(message: string): ArsenalError {
  return new ArsenalError("not_found", message, ExitCode.notFound);
}

export function conflict(message: string): ArsenalError {
  return new ArsenalError("conflict", message, ExitCode.conflict);
}

export function rejected(message: string): ArsenalError {
  return new ArsenalError("rejected", message, ExitCode.rejected);
}

export function unexpected(message: string): ArsenalError {
  return new ArsenalError("unexpected", message, ExitCode.unexpected);
}

export function network(message: string): ArsenalError {
  return new ArsenalError("network", message, ExitCode.network);
}

export function toArsenalError(error: unknown): ArsenalError {
  if (error instanceof ArsenalError) {
    return error;
  }
  if (error instanceof ZodError) {
    const message = error.issues.map((issue) => issue.message).join("; ");
    return rejected(message.length > 0 ? message : "Validation failed.");
  }
  if (error instanceof Error) {
    return unexpected(error.message);
  }
  return unexpected("Unexpected error");
}

export function isNodeError(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
