import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ArsenalError } from "../../src/domain/errors.js";
import { removeStaleLock, withLock } from "../../src/storage/lock.js";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function lockPath(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "arsenal-lock-"));
  directories.push(directory);
  return path.join(directory, "library.lock");
}

describe("withLock", () => {
  it("conflicts while another holder's lock is fresh", async () => {
    const lock = await lockPath();
    await writeFile(lock, "123\n0\nother\n");
    await expect(withLock(lock, async () => "ran")).rejects.toBeInstanceOf(ArsenalError);
    expect(await readFile(lock, "utf8")).toBe("123\n0\nother\n");
  });

  it("recovers a stale lock", async () => {
    const lock = await lockPath();
    await writeFile(lock, "123\n0\nabandoned\n");
    const old = new Date(Date.now() - 10 * 60 * 1000);
    await utimes(lock, old, old);
    expect(await withLock(lock, async () => "ran")).toBe("ran");
  });
});

describe("removeStaleLock", () => {
  it("keeps a lock that another process took after it was judged stale", async () => {
    const lock = await lockPath();
    await writeFile(lock, "456\n1\nnew-holder\n");
    await removeStaleLock(lock, "123\n0\nabandoned\n");
    expect(await readFile(lock, "utf8")).toBe("456\n1\nnew-holder\n");

    await removeStaleLock(lock, "456\n1\nnew-holder\n");
    await expect(readFile(lock, "utf8")).rejects.toThrow();
  });
});
