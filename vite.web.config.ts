import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static web build for the GitHub Pages demo (notes/MULTI-TARGET.ja.md, phase C).
// electron-vite always emits the three Electron bundles (main / preload /
// renderer), so the browser-only demo gets its own plain Vite config that builds
// just the renderer with `TODAILY_STORAGE=local` (the localStorage-backed
// LocalStore). Mirrors the `renderer` block of electron.vite.config.ts.
export default defineConfig({
  root: resolve(__dirname, "client"),
  // Relative asset paths so the build works under a GitHub Pages project subpath
  // (`/<repo>/`) without server rewrites — the app uses hash routing (SPEC#routing).
  base: "./",
  plugins: [react(), tailwindcss()],
  define: {
    "import.meta.env.TODAILY_STORAGE": JSON.stringify("local"),
  },
  build: {
    // Keep separate from electron-vite's `out/` (and the `dist/` electron-builder
    // output). See .gitignore.
    outDir: resolve(__dirname, "dist-web"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, "client/index.html"),
    },
  },
});
