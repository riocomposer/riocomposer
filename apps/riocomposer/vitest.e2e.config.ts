import { defineConfig } from "vitest/config";

/** The end-to-end tests: each file starts the built app (`npm run build` first) and drives it (ADR 0029). */
export default defineConfig({
  test: {
    include: ["e2e/**/*.e2e.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // One Electron app at a time: they share the GPU and the screen.
    fileParallelism: false,
  },
});
