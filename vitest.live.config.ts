import { defineConfig, mergeConfig } from "vitest/config";
import vitestConfig from "./vitest.config.js";

export default mergeConfig(
  vitestConfig,
  defineConfig({
    test: {
      env: {
        ARSENAL_LIVE_TESTS: "1",
      },
      include: ["tests/integration/live-skills.test.ts"],
    },
  }),
);
