import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Test files share one running server, so run them one at a time
    fileParallelism: false,
    testTimeout: 15000,
    hookTimeout: 60000,
    reporters: ["verbose"],
    sequence: {
      sequential: true,
    },
  },
});
