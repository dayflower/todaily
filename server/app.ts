// The HTTP API handler for the Node local server (notes/MULTI-TARGET.ja.md
// phase A). One endpoint — `POST /api` with a `{ channel, args }` body — routed
// through the same shared dispatch table the Electron IPC layer uses, so the two
// transports never drift. The renderer's HttpStore is the only client.

import type { IncomingMessage, ServerResponse } from "node:http";
import { type DispatchContext, dispatch } from "../electron/main/dispatch";

// The two channels the dispatch table omits because they diverge by transport.
// Over HTTP the folders are environment-controlled and read-only, so both are
// no-ops that just echo the current settings (matching the renderer's
// expectation of an AppSettings result).
const PATH_SETTERS = new Set([
  "todaily:set-vault-root",
  "todaily:set-commands-dir",
]);

interface ApiRequest {
  channel: string;
  args: unknown[];
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

// Build the `POST /api` handler. Returns true if it handled the request, so the
// caller can fall through to static file serving / the Vite dev middleware for
// everything else.
export function createApiHandler(
  ctx: DispatchContext,
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  return async (req, res) => {
    const url = req.url ?? "";
    if (!url.startsWith("/api")) return false;

    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return true;
    }

    try {
      const { channel, args } = JSON.parse(await readBody(req)) as ApiRequest;

      // Read-only path setters: echo the current settings.
      if (PATH_SETTERS.has(channel)) {
        sendJson(res, 200, { ok: true, value: await ctx.settings.load() });
        return true;
      }

      const handler = dispatch[channel];
      if (!handler) {
        sendJson(res, 404, { ok: false, error: `Unknown channel: ${channel}` });
        return true;
      }

      const value = await handler(ctx, args ?? []);
      sendJson(res, 200, { ok: true, value });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { ok: false, error });
    }
    return true;
  };
}
