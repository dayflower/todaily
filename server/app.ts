// The HTTP API handler for the Node local server. One endpoint — `POST /api`
// with a `{ channel, args }` body — routed through the same shared dispatch
// table the Electron IPC layer uses, so the two
// transports never drift. The renderer's HttpStore is the only client.
//
// The endpoint is unauthenticated (single-user local tool), so it is defended
// against the browser-based attacks a loopback server is exposed to:
//   - DNS rebinding: the `Host` header must name a loopback host (or a
//     configured `allowedHosts`), so a request the browser sends to an attacker
//     domain rebound at 127.0.0.1 is refused before it reaches the dispatch table.
//   - Cross-site requests: an `Origin` header, when present, must be same-host,
//     and the body must be `application/json` — which is not a CORS-safelisted
//     content type, so a cross-origin call is forced through a preflight this
//     server never answers with CORS headers, and the browser blocks it.
//   - Memory-exhaustion: the request body is capped.

import type { IncomingMessage, ServerResponse } from "node:http";
import { type DispatchContext, dispatch } from "../backend/dispatch";
import { PATH_SETTER_CHANNELS } from "../client/store/channels";

// The two channels the dispatch table omits because they diverge by transport
// (the shared channel map marks them, so this can't drift from the table).
// Over HTTP the folders are environment-controlled and read-only, so both are
// no-ops that just echo the current settings (matching the renderer's
// expectation of an AppSettings result).
const PATH_SETTERS = new Set(PATH_SETTER_CHANNELS);

// Hostnames that are always trusted: the loopback interface the server binds by
// default. `::1` is the IPv6 loopback as `URL.hostname` / a bracket-stripped
// `Host` header reports it.
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "::1"];

// 8 MiB — comfortably above any real `{ channel, args }` payload (the largest is
// a wiki page body), small enough that a flood can't exhaust memory.
const DEFAULT_MAX_BODY_BYTES = 8 * 1024 * 1024;

interface ApiRequest {
  channel: string;
  args: unknown[];
}

export interface ApiHandlerOptions {
  // Extra hostnames permitted in the `Host` / `Origin` headers, merged with the
  // loopback defaults. Set this (via TODAILY_ALLOWED_HOSTS) only for a deliberate
  // non-loopback deployment — it widens the DNS-rebinding surface.
  allowedHosts?: string[];
  // Max request body in bytes (default 8 MiB).
  maxBodyBytes?: number;
}

// Thrown by `readBody` when the body exceeds the cap; mapped to a 413.
class BodyTooLargeError extends Error {}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

async function readBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += (chunk as Buffer).length;
    if (total > maxBytes) throw new BodyTooLargeError();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// The hostname from a `Host` header (`host[:port]`, IPv6 in brackets), lowercased
// and without the port or brackets. Null when absent/unparseable.
function hostnameFromHost(host: string | undefined): string | null {
  if (!host) return null;
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? null : host.slice(1, end).toLowerCase();
  }
  return host.split(":")[0].toLowerCase();
}

// The hostname from an `Origin` header (a full URL). Null when it's not a URL
// (e.g. the opaque "null" origin), which we treat as untrusted.
function hostnameFromOrigin(origin: string): string | null {
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

// Build the `POST /api` handler. Returns true if it handled the request, so the
// caller can fall through to static file serving / the Vite dev middleware for
// everything else.
export function createApiHandler(
  ctx: DispatchContext,
  options: ApiHandlerOptions = {},
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const allowedHosts = new Set(
    [...LOOPBACK_HOSTS, ...(options.allowedHosts ?? [])].map((h) =>
      h.toLowerCase(),
    ),
  );
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

  return async (req, res) => {
    const url = req.url ?? "";
    if (!url.startsWith("/api")) return false;

    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return true;
    }

    // DNS-rebinding defense: the Host must name a trusted (loopback/allowed) host.
    const host = hostnameFromHost(req.headers.host);
    if (!host || !allowedHosts.has(host)) {
      sendJson(res, 403, { ok: false, error: "Forbidden" });
      return true;
    }

    // Cross-site defense: a present Origin must be same-host as well.
    const origin = req.headers.origin;
    if (origin !== undefined) {
      const originHost = hostnameFromOrigin(origin);
      if (!originHost || !allowedHosts.has(originHost)) {
        sendJson(res, 403, { ok: false, error: "Forbidden" });
        return true;
      }
    }

    // Require JSON: not a CORS-safelisted content type, so a cross-origin caller
    // is forced through a preflight this server never allows.
    const contentType = (req.headers["content-type"] ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      sendJson(res, 415, { ok: false, error: "Unsupported Media Type" });
      return true;
    }

    try {
      const { channel, args } = JSON.parse(
        await readBody(req, maxBodyBytes),
      ) as ApiRequest;

      // Read-only path setters: echo the current settings.
      if (PATH_SETTERS.has(channel)) {
        sendJson(res, 200, { ok: true, value: await ctx.settings.load() });
        return true;
      }

      // The entry's re-sync/notice metadata is for push transports (Electron);
      // over HTTP the renderer's HttpStore re-syncs itself after the call.
      const entry = dispatch[channel];
      if (!entry) {
        sendJson(res, 404, { ok: false, error: `Unknown channel: ${channel}` });
        return true;
      }

      const value = await entry.handler(ctx, args ?? []);
      sendJson(res, 200, { ok: true, value });
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        sendJson(res, 413, { ok: false, error: "Payload too large" });
        return true;
      }
      // Log the detail server-side; return a generic message so absolute paths /
      // S3 keys / stack text never leak to the client.
      console.error("[todaily] /api handler error:", err);
      sendJson(res, 500, { ok: false, error: "Internal error" });
    }
    return true;
  };
}
