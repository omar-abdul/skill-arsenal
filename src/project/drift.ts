export type DriftKind = "current" | "outdated" | "modified" | "missing" | "unmanaged";

/** Compare a project copy with its lock record and the global library. */
export function classifyDrift(input: {
  onDiskHash: string | null;
  lockHash: string | null;
  globalHash: string | null;
}): DriftKind {
  if (input.lockHash === null) {
    return "unmanaged";
  }
  if (input.onDiskHash === null) {
    return "missing";
  }
  if (input.onDiskHash !== input.lockHash) {
    return "modified";
  }
  if (input.globalHash !== null && input.globalHash !== input.lockHash) {
    return "outdated";
  }
  return "current";
}
