// HMR dev server for the Node local target.
//
// One process serves both sides at the same origin, so the renderer's relative
// `/api` fetches just work and there is no proxy to configure:
//   - `POST /api`   → the shared dispatch table, via server/app.ts loaded through
//                     Vite's ssrLoadModule (TS executed on the fly, no build step)
//   - everything else → Vite's middlewares (renderer with full HMR)
//
// The build+serve counterpart is server/main.ts (npm run start:server).

import { createServer as createHttpServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const host = process.env.TODAILY_HOST ?? "127.0.0.1";
const port = Number(process.env.TODAILY_PORT ?? "4747");

const vite = await createViteServer({
  configFile: resolve(projectRoot, "vite.http.config.ts"),
  root: resolve(projectRoot, "client"),
  // middlewareMode lets us mount /api alongside Vite; appType "spa" keeps Vite's
  // index.html serving + history fallback. Allow fs access to the project root so
  // SSR can load server/ + electron/main/store/ (outside the client root).
  server: { middlewareMode: true, fs: { allow: [projectRoot] } },
  appType: "spa",
});

const { createApiHandler } = await vite.ssrLoadModule(
  resolve(projectRoot, "server/app.ts"),
);
const { createContext } = await vite.ssrLoadModule(
  resolve(projectRoot, "server/context.ts"),
);

const ctx = await createContext();
const handleApi = createApiHandler(ctx);

const server = createHttpServer(async (req, res) => {
  try {
    if (await handleApi(req, res)) return;
  } catch (err) {
    vite.ssrFixStacktrace(err);
    console.error("[todaily] dev server /api error:", err);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Internal error" }));
    return;
  }
  vite.middlewares(req, res);
});

server.listen(port, host, () => {
  console.log(`[todaily] dev server (HMR) on http://${host}:${port}`);
});
