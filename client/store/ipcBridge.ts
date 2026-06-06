// The `window.todaily` surface (SPEC §6.3) — the single, typed, whitelisted seam
// the preload exposes via contextBridge. Defined here as pure TS (no electron,
// no DOM) so BOTH sides share one contract: the preload (electron/preload) types
// its bridge object against it, and the renderer's IpcStore consumes it. If the
// two ever drift, the type error surfaces at build time.

import type { ItemEvent } from "../domain/events";
import type { Item, LogEntry, NewItem, TimelineEntry } from "../domain/types";
import type { ExportSummary } from "./types";

export interface TodaiilyBridge {
  // invoke channels (renderer → main, request/response) — mirror TodoStore plus
  // the main-initiated actions.
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  events(itemId: string): Promise<ItemEvent[]>;
  create(input: NewItem): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item>;
  remove(id: string): Promise<void>;
  reorder(orderedIds: string[]): Promise<void>;
  archiveDone(): Promise<Item[]>;
  export(): Promise<ExportSummary | null>;

  // Activity log (PLAN-ACTIVITY, SPEC §3.7 / §5.10). The main-process handlers
  // are registered in Phase C (electron/main/ipc.ts); this contract lands now so
  // the preload and IpcStore stay in lockstep.
  timeline(): Promise<TimelineEntry[]>;
  appendLog(body: string): Promise<LogEntry>;
  editLog(id: string, body: string): Promise<LogEntry>;
  removeLog(id: string): Promise<void>;
  endOfDay(): Promise<ExportSummary | null>;

  // send channels (main → renderer), each a subscription returning an
  // unsubscribe fn so React effects can clean up without leaking listeners.
  onFocusCapture(cb: () => void): () => void;
  onStoreChanged(cb: () => void): () => void;
  onExternalChange(cb: () => void): () => void;
}
