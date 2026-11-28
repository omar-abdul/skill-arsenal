import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Git-backed integration tests create, clone, and remove temporary worktrees.
    // Serialize files to avoid Windows filesystem-lock contention between workers.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
