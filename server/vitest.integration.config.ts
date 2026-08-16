import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/integration/**/*.test.ts", "test/acceptance/**/*.test.ts"],
    // All live Temporal tests use one fixed local task queue. Serial files
    // prevent a worker from one recovery proof claiming another's activity.
    fileParallelism: false,
  },
});
