import { resolve } from "node:path";
import { defineConfig } from "vite";

// Bundle the Node local server into a single
// runnable file. An SSR/Node target so Node built-ins stay external and
// `node dist-server/main.js` just works. Reuses the Electron-free persistence
// services (backend/store/*) and the shared dispatch table (backend/dispatch.ts).
export default defineConfig({
  build: {
    ssr: resolve(__dirname, "server/main.ts"),
    outDir: resolve(__dirname, "dist-server"),
    emptyOutDir: true,
    target: "node20",
    rollupOptions: {
      // .mjs so Node treats it as ESM without a package.json "type": "module"
      // (which would break the CJS Electron main bundle).
      output: { format: "esm", entryFileNames: "main.mjs" },
    },
  },
});
