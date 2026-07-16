// Transport-guard tests for the Node HTTP API handler. These cover the
// browser-attack defenses layered over the shared dispatch table (Host / Origin
// / Content-Type / body-size), not the dispatch logic itself (backend/ covers
// that). The handler only needs a minimal DispatchContext — most guards reject
// before any service method is reached.

import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, test, vi } from "vitest";
import type { DispatchContext } from "../backend/dispatch";
import { createApiHandler } from "./app";

// A fake request: an async-iterable body plus the headers the guards read.
function makeReq(opts: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
}): IncomingMessage {
  const { method = "POST", url = "/api", headers = {}, body = "{}" } = opts;
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  // A valid loopback request unless the test overrides these.
  const withDefaults = {
    host: "127.0.0.1:4747",
    "content-type": "application/json",
    ...lower,
  };
  return {
    method,
    url,
    headers: withDefaults,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(body, "utf8");
    },
  } as unknown as IncomingMessage;
}

// A fake response capturing the status and JSON body.
function makeRes(): {
  res: ServerResponse;
  status: () => number;
  json: () => { ok: boolean; value?: unknown; error?: string };
} {
  let status = 0;
  let payload = "";
  const res = {
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(chunk?: string) {
      if (chunk) payload = chunk;
    },
  } as unknown as ServerResponse;
  return {
    res,
    status: () => status,
    json: () => JSON.parse(payload),
  };
}

// A DispatchContext whose settings.load() returns a fixed value; `command-run`
// etc. are never reached by these tests.
function ctxWith(load: () => Promise<unknown>): DispatchContext {
  return {
    service: {} as DispatchContext["service"],
    settings: {
      load,
      update: vi.fn(),
    } as unknown as DispatchContext["settings"],
    storageMode: "fs",
  };
}

describe("createApiHandler transport guards", () => {
  test("passes non-/api requests through (returns false)", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res } = makeRes();
    expect(await handle(makeReq({ url: "/index.html" }), res)).toBe(false);
  });

  test("rejects a non-POST method with 405", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res, status } = makeRes();
    await handle(makeReq({ method: "GET" }), res);
    expect(status()).toBe(405);
  });

  test("rejects a non-loopback Host (DNS rebinding) with 403", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res, status } = makeRes();
    await handle(makeReq({ headers: { host: "evil.example:4747" } }), res);
    expect(status()).toBe(403);
  });

  test("rejects a cross-origin Origin with 403", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res, status } = makeRes();
    await handle(makeReq({ headers: { origin: "https://evil.example" } }), res);
    expect(status()).toBe(403);
  });

  test("accepts a same-host loopback Origin", async () => {
    const handle = createApiHandler(ctxWith(async () => ({ theme: "x" })));
    const { res, status } = makeRes();
    await handle(
      makeReq({
        headers: { origin: "http://127.0.0.1:4747" },
        body: JSON.stringify({ channel: "todaily:get-settings", args: [] }),
      }),
      res,
    );
    expect(status()).toBe(200);
  });

  test("rejects a non-JSON content type with 415", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res, status } = makeRes();
    await handle(makeReq({ headers: { "content-type": "text/plain" } }), res);
    expect(status()).toBe(415);
  });

  test("rejects a body over the size cap with 413", async () => {
    const handle = createApiHandler(
      ctxWith(async () => ({})),
      {
        maxBodyBytes: 8,
      },
    );
    const { res, status } = makeRes();
    await handle(makeReq({ body: "x".repeat(64) }), res);
    expect(status()).toBe(413);
  });

  test("rejects an unknown channel with 404", async () => {
    const handle = createApiHandler(ctxWith(async () => ({})));
    const { res, status } = makeRes();
    await handle(
      makeReq({ body: JSON.stringify({ channel: "todaily:nope", args: [] }) }),
      res,
    );
    expect(status()).toBe(404);
  });

  test("dispatches a valid request and returns the value", async () => {
    const handle = createApiHandler(ctxWith(async () => ({ theme: "ocean" })));
    const { res, status, json } = makeRes();
    await handle(
      makeReq({
        body: JSON.stringify({ channel: "todaily:get-settings", args: [] }),
      }),
      res,
    );
    expect(status()).toBe(200);
    expect(json()).toEqual({ ok: true, value: { theme: "ocean" } });
  });

  test("a handler error returns a generic 500 (no detail leak)", async () => {
    const handle = createApiHandler(
      ctxWith(async () => {
        throw new Error("/Users/secret/vault/data.json is corrupt");
      }),
    );
    const { res, status, json } = makeRes();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await handle(
      makeReq({
        body: JSON.stringify({ channel: "todaily:get-settings", args: [] }),
      }),
      res,
    );
    expect(status()).toBe(500);
    expect(json().error).toBe("Internal error");
  });

  test("allowedHosts widens the accepted Host set", async () => {
    const handle = createApiHandler(
      ctxWith(async () => ({})),
      {
        allowedHosts: ["todaily.local"],
      },
    );
    const { res, status } = makeRes();
    await handle(
      makeReq({
        headers: { host: "todaily.local:4747" },
        body: JSON.stringify({ channel: "todaily:get-settings", args: [] }),
      }),
      res,
    );
    expect(status()).toBe(200);
  });
});
