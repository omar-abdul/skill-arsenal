import { open, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { conflict, isNodeError } from "../domain/errors.js";

const staleLockMs = 5 * 60 * 1000;

async function lockIsStale(lockPath: string): Promise<boolean> {
  try {
    const info = await stat(lockPath);
    return Date.now() - info.mtimeMs > staleLockMs;
  } catch (error: unknown) {
    if (isNodeError(error, "ENOENT")) {
      return true;
    }
    throw error;
  }
}

/** Exclusive lock file with stale recovery. The lock lives outside the synced library. */
export async function withLock<T>(lockPath: string, fn: () => Promise<T>): Promise<T> {
  await mkdir(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(lockPath, "wx");
      try {
        await handle.writeFile(`${process.pid}\n${Date.now()}\n`, "utf8");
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
      const stale = await lockIsStale(lockPath);
      if (!stale || attempt === 1) {
        throw conflict("Another Arsenal process holds the library lock.");
      }
      await rm(lockPath, { force: true });
    }
  }
  throw conflict("Another Arsenal process holds the library lock.");
}

export async function readLockStamp(lockPath: string): Promise<string> {
  return readFile(lockPath, "utf8");
}
