import { rm } from "node:fs/promises";
import path from "node:path";
import tailwind from "bun-plugin-tailwind";

const outdir = path.join(process.cwd(), "dist");
await rm(outdir, { recursive: true, force: true });

// HTML entrypoint lives under client/ (not src/).
const entrypoints = [...new Bun.Glob("client/**/*.html").scanSync()];

// Storage backend baked into this build. Default "local" so a plain
// `bun run build` produces the static, server-less demo (GitHub Pages);
// pass TODAILY_STORAGE=api to build the server-backed client.
const storage = process.env.TODAILY_STORAGE ?? "local";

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
