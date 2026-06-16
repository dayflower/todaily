// The store's shared mutable state + its single persist definition (Phase 4 #6).
//
// `TodoService` was one class mixing in-memory mutation, vault file I/O, and the
// end-of-day pipeline. Splitting those concerns into separate services means they
// must still operate on ONE working set — `create` touches items + logs, `restore`
// touches files + items + logs, `endOfDay` touches everything — so the day's data
// lives here in a single object every service shares by reference. Reassignments
// (`state.items = state.items.filter(...)`) stay visible across all holders.
//
// `persist` is likewise defined once (it captures `file` + `state`) and injected
// into each service, so the on-disk blob shape has a single source of truth rather
// than being re-spelled at every call site.

import type {
  LogEntry,
  MeetingItem,
  TaskItem,
} from "../../../client/domain/types";
import type { FileStore, PersistedBlob } from "./fileStore";

export interface StoreState {
  items: TaskItem[];
  // The unified, day-scoped activity log (schema 5): one
  // append-ordered array holding both `user` notes and `system` milestone lines.
  // Mirrored to the daily file and cleared at end-of-day.
  logs: LogEntry[];
  // The day-scoped Meetings list (schema 4). Mirrored to `meeting/YYYYMM/` files
  // and cleared at end-of-day, like `logs`.
  meetings: MeetingItem[];
  // The day's free-form Markdown document. Exported as lede
  // prose into the daily file and cleared at end-of-day, like `logs`.
  notes: string;
  // When the current working-day session started: the working day
  // is derived from this (not `new Date()`), so end-of-day targets the session's
  // day even across midnight. Persisted (defended with `?? null`); set by the
  // first day-scoped mutation (`ensureSession`) or explicit `startDay`, cleared at
  // end-of-day.
  sessionStartedAt: string | null;
  // The local `YYYY-MM-DD` finalized by the most recent end-of-day (in-memory
  // only — lost on relaunch, by design): used to disable a same-day `Start day`
  // until the working day has rolled over. NOT persisted.
  lastSessionDay: string | null;
  // Undo-end-of-day snapshot (session-only, in-memory): the day-scoped streams
  // (`logs` / `meetings` / `notes`) captured just before the most recent
  // `endOfDay` cleared them, so `undoEndOfDay` can put them back. NOT persisted
  // — it lives only for this process, holds only the last EOD, and is dropped
  // once consumed. Archived items are intentionally NOT snapshotted (undo never
  // un-archives — by design).
  undoSnapshot: {
    logs: LogEntry[];
    meetings: MeetingItem[];
    notes: string;
  } | null;
}

// A debounced, atomic write-through of the day's persisted streams.
export type Persist = () => void;

// Hydrate the shared state from a loaded blob. `lastSessionDay` / `undoSnapshot`
// are in-memory only, so they always start cleared.
export function makeStoreState(blob: PersistedBlob): StoreState {
  return {
    items: blob.items,
    logs: blob.logs,
    // Backfill `tags` / `starred` for meetings persisted before those fields
    // existed (no migration), mirroring the `sessionStartedAt` defense below —
    // keeps in-memory state's `tags` a real array and `starred` a real boolean
    // so the renderer needs no `?? []` / `?? false`.
    meetings: blob.meetings.map((m) => ({
      ...m,
      tags: m.tags ?? [],
      starred: m.starred ?? false,
    })),
    notes: blob.notes,
    // Defend a blob written before `sessionStartedAt` existed (no migration).
    sessionStartedAt: blob.sessionStartedAt ?? null,
    lastSessionDay: null,
    undoSnapshot: null,
  };
}

// The single definition of what gets written (and the only persisted fields —
// `lastSessionDay` / `undoSnapshot` are intentionally omitted).
export function makePersist(file: FileStore, state: StoreState): Persist {
  return () =>
    file.save({
      items: state.items,
      logs: state.logs,
      meetings: state.meetings,
      notes: state.notes,
      sessionStartedAt: state.sessionStartedAt,
    });
}
