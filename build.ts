import { rm } from "node:fs/promises";
import path from "node:path";
import tailwind from "bun-plugin-tailwind";

const outdir = path.join(process.cwd(), "dist");
await rm(outdir, { recursive: true, force: true });

// HTML entrypoint lives under client/ (not src/).
const entrypoints = [...new Bun.Glob("client/**/*.html").scanSync()];

// Storage backend baked into this build. Defaults to the in-memory store
// (PLAN-ELECTRON Phase 2 — the only working impl right now). The `local`
// localStorage demo is spec'd out (LocalStore is a stub), and this Bun build is
// itself slated for removal once Phase 3 swaps in electron-vite.
const storage = process.env.TODAILY_STORAGE ?? "memory";

const result = await Bun.build({
  entrypoints,
  outdir,
  plugins: [tailwind],
  minify: true,
  target: "browser",
  sourcemap: "linked",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "import.meta.env.TODAILY_STORAGE": JSON.stringify(storage),
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const output of result.outputs) {
  console.log(
    ` ${path.relative(process.cwd(), output.path)}  ${(output.size / 1024).toFixed(1)} KB`,
  );
}
