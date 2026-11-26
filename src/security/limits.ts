/** Bounds for untrusted skill trees. Executable bits are not part of these limits. */
export const skillLimits = {
  maxFiles: 500,
  maxFileBytes: 2 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
  maxDepth: 8,
  maxCatalogEntries: 5000,
} as const;
