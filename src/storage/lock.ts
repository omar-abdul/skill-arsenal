import { randomBytes } from "node:crypto";
import { open, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { conflict, isNodeError } from "../domain/errors.js";

const staleLockMs = 5 * 60 * 1000;

/**
 * The lock's stamp when the lock is stale, or null while it is held. A live holder refreshes the
 * mtime every minute, so an old mtime means the holder is gone.
 */
async function staleStamp(lockPath: string): Promise<string | null> {
  try {
    const info = await stat(lockPath);
    if (Date.now() - info.mtimeMs <= staleLockMs) {
      return null;
    }
    return await readFile(lockPath, "utf8");
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return "";
    }
    throw error;
  }
}

/**
 * Remove a stale lock only if it still carries the stamp judged stale. Two processes can find the
 * same stale lock; once the first replaces it with its own, the second must not delete that one.
 */
export async function removeStaleLock(lockPath: string, stamp: string): Promise<void> {
  let current: string;
  try {
    current = await readFile(lockPath, "utf8");
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return;
    }
    throw error;
  }
  if (current === stamp) {
    await rm(lockPath, { force: true });
  }
}

/** Exclusive lock file with stale recovery. The lock lives outside the synced library. */
export async function withLock<T>(lockPath: string, fn: () => Promise<T>): Promise<T> {
  await mkdir(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      try {
        await handle.writeFile(
          `${process.pid}\n${Date.now()}\n${randomBytes(8).toString("hex")}\n`,
          "utf8",
        );
        // Long-running Git operations must not look stale to a concurrent Arsenal process.
        const heartbeat = setInterval(() => {
          const now = new Date();
          void handle.utimes(now, now).catch(() => undefined);
        }, 60_000);
        heartbeat.unref();
        try {
          return await fn();
        } finally {
          clearInterval(heartbeat);
        }
      } finally {
        await handle.close();
        await rm(lockPath, { force: true });
      }
    } catch (error: unknown) {
      if (!isNodeError(error, "EEXIST")) {
        throw error;
      }
      const stamp = await staleStamp(lockPath);
      if (stamp === null || attempt === 1) {
        throw conflict("Another Arsenal process holds the library lock.");
      }
      await removeStaleLock(lockPath, stamp);
    }
  }
  throw conflict("Another Arsenal process holds the library lock.");
}

export async function readLockStamp(lockPath: string): Promise<string> {
  return readFile(lockPath, "utf8");
}
