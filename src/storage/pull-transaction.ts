import { lstat, mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { conflict, isNodeError, rejected } from "../domain/errors.js";
import type { LibraryLayout } from "./home.js";
import { writeJsonAtomic } from "./json.js";

const markerSchema = z
  .object({ schemaVersion: z.literal(1), phase: z.enum(["prepared", "published"]).optional() })
  .strict();
const backupName = "pull-library-previous";
const markerName = "pull-pending.json";

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) return false;
    throw error;
  }
}

/** Called while holding the library lock, before any reader can initialize missing storage. */
export async function recoverPendingPull(layout: LibraryLayout): Promise<void> {
  const marker = path.join(layout.tmpRoot, markerName);
  const previous = path.join(layout.tmpRoot, backupName);
  if (!(await exists(marker))) {
    if (await exists(previous)) {
      throw conflict(
        `A previous library backup remains at ${previous}. Review it before continuing.`,
      );
    }
    return;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(marker, "utf8")) as unknown;
  } catch {
    throw rejected("Invalid pending pull marker. Recover the library manually.");
  }
  const parsed = markerSchema.safeParse(raw);
  if (!parsed.success) {
    throw rejected("Invalid pending pull marker. Recover the library manually.");
  }
  const hasOld = await exists(previous);
  if (hasOld && !(await lstat(previous)).isDirectory()) {
    throw rejected("Invalid pull backup. Recover the library manually.");
  }
  const hasCurrent = await exists(layout.libraryRoot);
  if (parsed.data.phase === "published" && hasCurrent) {
    // The new snapshot is committed; resume only backup cleanup, never roll it back.
    if (hasOld) await rm(previous, { recursive: true });
    await rm(marker);
    return;
  }
  if (hasOld && hasCurrent) {
    // Keep both snapshots. Do not destroy changes made after an interrupted swap.
    const quarantine = path.join(
      layout.tmpRoot,
      `pull-interrupted-${randomBytes(6).toString("hex")}`,
    );
    await rename(layout.libraryRoot, quarantine);
    await rename(previous, layout.libraryRoot);
    await rm(marker);
    throw conflict(`Recovered the previous library. Review the interrupted copy at ${quarantine}.`);
  }
  if (hasOld) {
    await rename(previous, layout.libraryRoot);
    await rm(marker);
    throw conflict("Recovered the previous library after an interrupted pull. Retry the command.");
  }
  if (!hasCurrent)
    throw conflict("Pull recovery requires manual attention: both library snapshots are missing.");
  // Nothing was moved after the marker was prepared.
  await rm(marker);
}

/** Swap a fully validated candidate; on failure leave the old tree recoverable. */
export async function publishPulledLibrary(
  layout: LibraryLayout,
  candidate: string,
  afterPublish: () => Promise<void>,
): Promise<void> {
  await mkdir(layout.tmpRoot, { recursive: true });
  const previous = path.join(layout.tmpRoot, backupName);
  const marker = path.join(layout.tmpRoot, markerName);
  if ((await exists(previous)) || (await exists(marker))) {
    throw conflict("An older pull transaction needs recovery before publishing.");
  }
  await writeJsonAtomic(marker, { schemaVersion: 1, phase: "prepared" });
  try {
    await rename(layout.libraryRoot, previous);
    await rename(candidate, layout.libraryRoot);
    await afterPublish();
    await writeJsonAtomic(marker, { schemaVersion: 1, phase: "published" });
  } catch (error: unknown) {
    // Keep the marker when rollback is incomplete so the next command can recover.
    if (await exists(previous)) {
      if (await exists(layout.libraryRoot)) {
        const quarantine = path.join(
          layout.tmpRoot,
          `pull-interrupted-${randomBytes(6).toString("hex")}`,
        );
        await rename(layout.libraryRoot, quarantine);
      }
      await rename(previous, layout.libraryRoot);
    }
    // If rollback itself fails, preserve the marker for the next invocation.
    await rm(marker);
    throw error;
  }
  // A cleanup failure leaves a published marker; next invocation resumes deletion.
  await rm(previous, { recursive: true });
  await rm(marker);
}
