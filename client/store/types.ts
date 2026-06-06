// The storage seam (SPEC §4.1). One interface, swappable implementations chosen
// at build time (memory now; `ipc` / `local` later). The renderer talks ONLY to
// this — never to fetch / localStorage / ipcRenderer directly (SPEC §4.4).

import type { ItemEvent } from "../domain/events";
import type { Item, LogEntry, NewItem, TimelineEntry } from "../domain/types";

export type { Item, ItemEvent, LogEntry, NewItem, TimelineEntry };

export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  events(itemId: string): Promise<ItemEvent[]>;

  // Writes — each write also records the appropriate ItemEvent(s) via the
  // shared domain `diffItem`, so behavior matches across every mode.
  create(input: NewItem): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item>;
  remove(id: string): Promise<void>;

  // Reorder top-level siblings; pass the full top-level id order (SPEC §5.3 —
  // a full rewrite per drop is fine for a single user).
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (SPEC §3.7 / §5.10). `logs` are their own stream, separate
  // from the item audit log: these do NOT emit `ItemEvent`s.
  //
  // The merged, time-ordered, day-scoped view of user notes + curated item
  // events (built via the shared `buildTimeline`, so every mode agrees).
  timeline(): Promise<TimelineEntry[]>;
  // Append a user note; the store mints the id / `createdAt`.
  appendLog(body: string): Promise<LogEntry>;
  editLog(id: string, body: string): Promise<LogEntry>;
  // Physical delete for the first cut (SPEC §8).
  removeLog(id: string): Promise<void>;
}

// Summary returned by a one-way export (SPEC §6.3 / §8). `null` from
// `TodoClient.export` means "not available in this mode" (the `local` demo and
// the in-memory store have no filesystem to write to).
export interface ExportSummary {
  dir: string;
  itemCount: number;
  fileCount: number;
}

// What `App.tsx` actually talks to: the storage interface (above) plus the two
// main-initiated toolbar actions (SPEC §5.1 / §8) and a change subscription, so
// the renderer never reaches for `window.todaily` directly (SPEC §4.4).
export interface TodoClient extends TodoStore {
  // Manual end-of-day archive — move every active `done` item to `archived`
  // (SPEC §5.1). Pure data mutation, so it works in every mode. Returns the
  // updated items.
  archiveDone(): Promise<Item[]>;

  // One-way export to Markdown / JSON on disk (SPEC §8). `ipc`-only; resolves to
  // `null` in modes with no filesystem (the in-memory store, the `local` demo).
  export(): Promise<ExportSummary | null>;

  // Manual end-of-day (SPEC §3.7 / §5.10): export today's notes + curated
  // events to a daily-Markdown file, then clear the day's `logs` from the blob
  // (`items` / `events` untouched). Main-initiated, like `export`; resolves to
  // `null` in modes with no filesystem (the day's logs are still cleared).
  endOfDay(): Promise<ExportSummary | null>;

  // Subscribe to main-initiated mutations (archive-done, future import): the
  // callback fires after main pushes `todaily:store-changed` (SPEC §4.4). Returns
  // an unsubscribe fn. A no-op (returns a noop unsubscribe) where main can't push.
  subscribe(onChange: () => void): () => void;

  // Subscribe to the global quick-capture hotkey (SPEC §6.3 `todaily:focus-capture`):
  // the callback fires when main brings the window forward, so the renderer can
  // focus its quick-capture input. Returns an unsubscribe fn. A no-op where there
  // is no global hotkey (the in-memory store, the `local` demo).
  onFocusCapture(onCapture: () => void): () => void;
}
