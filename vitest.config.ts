import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "examples/**/*.test.ts"],
    // Process tests wait on real processes, which a loaded machine starts slowly: a test gets 30 s,
    // and the keeper helpers' \`waitFor\` gives up at 25 s, so its message says what never came.
    // A hook gets what a test gets: some compile with TypeScript, which a loaded machine runs as slowly.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
