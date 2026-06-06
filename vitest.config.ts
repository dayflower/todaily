import { defineConfig } from "vitest/config";

// Unit tests run on Node — the suites under client/ cover the pure domain and
// store logic (no DOM), and the suites under electron/ cover the main-process
// store (fs persistence, service). Kept separate from electron.vite.config.ts
// (which vitest does not auto-load, since it only looks for vite.config.*).
export default defineConfig({
  test: {
    include: ["client/**/*.test.ts", "electron/**/*.test.ts"],
    environment: "node",
  },
});
