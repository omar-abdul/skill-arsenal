import { isDeepStrictEqual } from "node:util";

export const mergeSides = ["local", "remote"] as const;
export type MergeSide = (typeof mergeSides)[number];

export type KeyedMerge<T> = {
  /** Present keys only; an absent key means the entry is deleted in the result. */
  merged: Map<string, T>;
  /** Keys both sides changed differently since the base, sorted. */
  conflicts: string[];
};

/**
 * Three-way merge of keyed library entries (skills by ID, sources by ID).
 *
 * Each entry is compared as a whole value. A side that left an entry as it was in the
 * base yields to the side that changed it; identical changes agree. With no common base
 * (unrelated histories) every entry counts as added, so only same-key, different-value
 * pairs conflict and nothing present on either side is dropped.
 */
export function mergeKeyed<T>(input: {
  base: ReadonlyMap<string, T>;
  local: ReadonlyMap<string, T>;
  remote: ReadonlyMap<string, T>;
  prefer?: MergeSide | undefined;
}): KeyedMerge<T> {
  const keys = [...new Set([...input.local.keys(), ...input.remote.keys(), ...input.base.keys()])];
  keys.sort();
  const merged = new Map<string, T>();
  const conflicts: string[] = [];
  for (const key of keys) {
    const base = input.base.get(key);
    const local = input.local.get(key);
    const remote = input.remote.get(key);
    let result: T | undefined;
    if (isDeepStrictEqual(local, remote) || isDeepStrictEqual(remote, base)) {
      result = local;
    } else if (isDeepStrictEqual(local, base)) {
      result = remote;
    } else {
      conflicts.push(key);
      result = input.prefer === "remote" ? remote : local;
    }
    if (result !== undefined) {
      merged.set(key, result);
    }
  }
  return { merged, conflicts };
}
