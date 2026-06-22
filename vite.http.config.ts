import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Renderer build for the Node local server (notes/MULTI-TARGET.ja.md phase A).
// Mirrors vite.web.config.ts but bakes `TODAILY_STORAGE=http` (the fetch-backed
// HttpStore) and outputs to dist-http/, which server/main.ts serves statically.
// This same config drives the HMR dev server (scripts/dev-server.mjs) via Vite's
// middleware mode.
export default defineConfig({
  root: resolve(__dirname, "client"),
  // Relative asset paths so the build is location-independent; the app uses hash
  // routing (SPEC#routing) so no server rewrites are needed.
  base: "./",
  plugins: [react(), tailwindcss()],
  define: {
    "import.meta.env.TODAILY_STORAGE": JSON.stringify("http"),
  },
  build: {
    // Keep separate from electron-vite's `out/` and the other build outputs.
    outDir: resolve(__dirname, "dist-http"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "client/index.html"),
    },
  },
});
