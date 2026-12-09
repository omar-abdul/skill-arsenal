import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";
import { isNodeError, notFound, rejected } from "../domain/errors.js";

export async function readJsonFile(filePath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      throw notFound(`Missing file ${filePath}.`);
    }
    throw error;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw rejected(`Invalid JSON in ${filePath}.`);
  }
}

export async function readJsonSchema<T>(filePath: string, schema: z.ZodType<T>): Promise<T> {
  const raw = await readJsonFile(filePath);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw rejected(`Invalid data in ${filePath}.`);
  }
  return parsed.data;
}

/** The exact text writeJsonAtomic stores, so callers can compare without writing. */
export function serializeJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const directory = path.dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temporary = path.join(
    directory,
    `.${path.basename(filePath)}.${randomBytes(4).toString("hex")}.tmp`,
  );
  await writeFile(temporary, serializeJson(value), "utf8");
  await rename(temporary, filePath);
}
