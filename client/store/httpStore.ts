// HttpStore — the renderer's TodoClient for `http` mode (the Node local server).
//
// Every plain method is generated from the shared method → channel map
// (channels.ts): a one-liner over `POST /api`, sent as `{ channel, args }` to
// the Node server, which dispatches through the shared table (server/app.ts) —
// the same map, so the two ends can't drift. The SPA is served same-origin by
// that server, so a relative `/api` works in both the built and the HMR-dev
// setups.
//
// No push channels: a single local instance only changes data through these
// calls (no server-pushed changes), so `subscribe` is fed
// locally — the main-initiated-looking actions (end-of-day / undo / restore)
// notify subscribers right after they resolve, and `onFocusCapture` is a no-op
// (no global hotkey in the browser).

import type { TodoItem } from "../domain/types";
import { CHANNELS, type InvokeMethod } from "./channels";
import type { ExportSummary, TodoClient } from "./types";

// The server's response envelope, a discriminated union on `ok`. `ok: false`
// carries a human-readable reason, re-thrown here so callers see a normal
// rejected promise. `error` stays optional defensively — a proxy or a foreign
// server could omit it.
type ApiResponse = { ok: true; value: unknown } | { ok: false; error?: string };

// POST one channel call to the server and unwrap the result. Rejects on a
// transport error or an `ok: false` envelope.
async function call(channel: string, args: unknown[]): Promise<unknown> {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channel, args }),
  });
  if (!res.ok) {
    throw new Error(`HttpStore: ${channel} failed (HTTP ${res.status})`);
  }
  const body = (await res.json()) as ApiResponse;
  if (!body.ok) {
    throw new Error(body.error ?? `HttpStore: ${channel} failed`);
  }
  return body.value;
}

// The main-initiated-looking mutations keep handwritten bodies (they notify the
// local subscribers, the push-channel substitute); every other invoke method is
// generated onto the prototype below.
type NotifyingMethod = "endOfDay" | "undoEndOfDay" | "restore";
const NOTIFYING: ReadonlySet<InvokeMethod> = new Set<NotifyingMethod>([
  "endOfDay",
  "undoEndOfDay",
  "restore",
]);

// Declaration merging: the generated pass-throughs live on the prototype at
// runtime; this interface declares them, so the class still `implements
// TodoClient` fully and callers keep the precise per-method types.
export interface HttpStore
  extends Pick<TodoClient, Exclude<InvokeMethod, NotifyingMethod>> {}

export class HttpStore implements TodoClient {
  // The server has a vault (local fs), so the vault-backed features show.
  readonly hasFileSystem = true;
  // The Vault / Commands folders are fixed by environment variables on the
  // server, so they are read-only in Settings (no folder picker).
  readonly pathsEditable = false;

  // Local subscribers, notified after a main-initiated-looking mutation resolves
  // (the push-channel substitute, see the file header).
  private readonly subscribers = new Set<() => void>();
  private notifySubscribers(): void {
    for (const cb of this.subscribers) cb();
  }

  // End-of-day pipeline / undo / restore — main-initiated-looking, so notify
  // local subscribers after they resolve.
  async endOfDay(): Promise<ExportSummary | null> {
    const summary = (await call(CHANNELS.endOfDay, [])) as ExportSummary | null;
    this.notifySubscribers();
    return summary;
  }
  async undoEndOfDay(): Promise<boolean> {
    const restored = (await call(CHANNELS.undoEndOfDay, [])) as boolean;
    if (restored) this.notifySubscribers();
    return restored;
  }
  async restore(id: string): Promise<TodoItem> {
    const restored = (await call(CHANNELS.restore, [id])) as TodoItem;
    this.notifySubscribers();
    return restored;
  }

  // Re-sync trigger. No server push (single local instance); the mutations above
  // notify these subscribers directly after they resolve.
  subscribe(onChange: () => void): () => void {
    this.subscribers.add(onChange);
    return () => this.subscribers.delete(onChange);
  }
  // No global quick-capture hotkey in the browser.
  onFocusCapture(): () => void {
    return () => {};
  }
  // No app menu in the browser.
  onOpenSettings(): () => void {
    return () => {};
  }
  // No Electron main process, so no navigation-history push — the flags stay
  // `{ false, false }` and the ‹ / › chevrons render disabled.
  onHistoryState(): () => void {
    return () => {};
  }
}

// Generate every plain pass-through from the shared map:
// `store.method(...args)` → `POST /api { channel, args }`. The per-method types
// are asserted by the merged interface above.
for (const [method, channel] of Object.entries(CHANNELS) as [
  InvokeMethod,
  string,
][]) {
  if (NOTIFYING.has(method)) continue;
  (
    HttpStore.prototype as unknown as Record<
      string,
      (...args: unknown[]) => Promise<unknown>
    >
  )[method] = (...args: unknown[]) => call(channel, args);
}
