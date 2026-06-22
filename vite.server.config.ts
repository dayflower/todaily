import { resolve } from "node:path";
import { defineConfig } from "vite";

// Bundle the Node local server (notes/MULTI-TARGET.ja.md phase A) into a single
// runnable file. An SSR/Node target so Node built-ins stay external and
// `node dist-server/main.js` just works. Reuses the Electron-free persistence
// services (electron/main/store/*) and the shared dispatch table.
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
