import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// Two projects, filtered by `--project <name>`:
//
// - "node": fast unit tests on Node — the suites under client/ cover the pure
//   domain and store logic (no DOM), the suites under backend/ cover the
//   Electron-free persistence backend (fs persistence, service), and the suites
//   under server/ cover the Node HTTP transport. This is the CI default
//   (`npm test`), kept Chrome-free.
// - "browser": renderer DOM/focus behavior in a real browser (`npm run
//   test:browser`, local only) — used for the keyboard-navigation
//   characterization tests. Runs on the locally installed Google Chrome via
//   Playwright's `channel`, so no bundled Chromium download is needed.
//
// Kept separate from electron.vite.config.ts (which vitest does not auto-load,
// since it only looks for vite.config.*).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "node",
          include: [
            "client/**/*.test.ts",
            "backend/**/*.test.ts",
            "server/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        plugins: [react(), tailwindcss()],
        test: {
          name: "browser",
          include: ["client/**/*.browser.test.tsx"],
          browser: {
            enabled: true,
            // Run headless so the test run doesn't pop a visible Chrome window.
            headless: true,
            provider: playwright({ launchOptions: { channel: "chrome" } }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
