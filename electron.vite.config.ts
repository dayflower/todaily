import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

// Three bundles (main / preload / renderer), per PLAN-ELECTRON Phase 3 and
// SPEC §7. The renderer keeps Vite HMR; main and preload are Node/CJS bundles.

// Storage backend baked into the renderer build (SPEC §4.3). Defaults to `ipc`
// — the renderer talks to the persisted main-process TodoService over the
// preload bridge (Phase 5). Override with TODAILY_STORAGE=local for the
// localStorage demo or =memory for an in-memory window. Mirrors the guarded read
// in client/store/index.ts.
const storage = process.env.TODAILY_STORAGE ?? "ipc";

// Keep `electron` and Node built-ins out of the main/preload bundles. `electron`
// must stay a runtime `require` so it resolves to Electron's injected API, not
// the npm package's binary-path shim. (electron-vite 5 bundles with rolldown;
// externalizeDepsPlugin only covers `dependencies`, and `electron` is a
// devDependency — so externalize explicitly here.) Add real main-process deps
// to this list as they appear in later phases.
const nodeExternal = ["electron", /^node:/];

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, "electron/main/index.ts"),
        external: nodeExternal,
        // CommonJS output: keeps `__dirname` available and matches the
        // package.json `main` field (out/main/index.js).
        output: { format: "cjs", entryFileNames: "[name].js" },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, "electron/preload/index.ts"),
        external: nodeExternal,
        // Sandboxed preload scripts (sandbox: true) must be CommonJS.
        output: { format: "cjs", entryFileNames: "[name].js" },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, "client"),
    // Relative asset paths so the built index.html loads over file:// in
    // production (loadFile in electron/main/index.ts).
    base: "./",
    plugins: [react(), tailwindcss()],
    define: {
      "import.meta.env.TODAILY_STORAGE": JSON.stringify(storage),
    },
    build: {
      rollupOptions: {
        input: resolve(__dirname, "client/index.html"),
      },
    },
  },
});
