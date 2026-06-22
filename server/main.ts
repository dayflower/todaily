// Production entry for the Node local server.
//
// Serves the pre-built renderer (dist-http, `npm run build:http`) as static files
// and routes `POST /api` to the shared dispatch table. localhost-only by default;
// no auth (single-user local tool). The HMR-dev counterpart lives in
// scripts/dev-server.mjs.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { createApiHandler } from "./app";
import { createContext } from "./context";

const HOST = process.env.TODAILY_HOST ?? "127.0.0.1";
const PORT = Number(process.env.TODAILY_PORT ?? "4747");
// The built renderer. `npm run start:server` runs from the project root, so the
// default resolves correctly; override with TODAILY_WEB_DIR if running elsewhere.
const WEB_DIR = resolve(process.env.TODAILY_WEB_DIR ?? "dist-http");

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

// Read a file under WEB_DIR for `urlPath`, guarding against path traversal.
// Returns null for a missing file or an escape attempt; the caller falls back to
// index.html (the SPA shell — hash routing means there is only one HTML entry).
async function readStatic(
  urlPath: string,
): Promise<{ body: Buffer; type: string } | null> {
  const rel = normalize(decodeURIComponent(urlPath)).replace(
    /^(\.\.[/\\])+/,
    "",
  );
  const filePath = join(WEB_DIR, rel);
  if (filePath !== WEB_DIR && !filePath.startsWith(WEB_DIR + sep)) return null;
  try {
    const body = await readFile(filePath);
    return {
      body,
      type: CONTENT_TYPES[extname(filePath)] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const ctx = await createContext();
  const handleApi = createApiHandler(ctx);

  const server = createServer(async (req, res) => {
    if (await handleApi(req, res)) return;

    const urlPath = (req.url ?? "/").split("?")[0];
    const asset = urlPath === "/" ? null : await readStatic(urlPath);
    if (asset) {
      res.writeHead(200, { "Content-Type": asset.type });
      res.end(asset.body);
      return;
    }

    // SPA fallback: serve index.html for `/` and any unmatched route.
    const shell = await readStatic("/index.html");
    if (shell) {
      res.writeHead(200, { "Content-Type": shell.type });
      res.end(shell.body);
      return;
    }
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(
      `Renderer build not found at ${WEB_DIR} — run "npm run build:http".`,
    );
  });

  server.listen(PORT, HOST, () => {
    console.log(`[todaily] http server listening on http://${HOST}:${PORT}`);
  });

  // Flush any pending debounced write before exiting, so a Ctrl-C (or a
  // container stop) never loses the last edits. Matters most for the S3 backend,
  // whose coarser debounce leaves a wider window of unwritten state. Idempotent
  // across both signals.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[todaily] ${signal} received — flushing pending writes`);
    server.close();
    ctx.service
      .flush()
      .catch((err) => console.error("[todaily] flush on exit failed", err))
      .finally(() => process.exit(0));
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("[todaily] http server failed to start", err);
  process.exit(1);
});
