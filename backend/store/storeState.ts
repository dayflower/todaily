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

import type { Persist, StoreState } from "../../client/domain/storeCore";
import type { FileStore, PersistedBlob } from "./fileStore";

// `StoreState` / `Persist` now live in the shared mutation core
// (client/domain/storeCore.ts) so the renderer's in-memory store and this main
// process share one definition. Re-exported here so existing main-side imports
// (`./storeState`) keep working; the blob hydration + persist wiring below stay
// here because they are fs / on-disk-blob coupled.
export type { Persist, StoreState };

// Hydrate the shared state from a loaded blob. `lastSessionDay` / `undoSnapshot`
// are in-memory only, so they always start cleared.
export function makeStoreState(blob: PersistedBlob): StoreState {
  return {
    items: blob.items,
    logs: blob.logs,
    // Backfill `tags` / `starred` for dailyTasks persisted before those fields
    // existed (no migration), mirroring the `sessionStartedAt` defense below —
    // keeps in-memory state's `tags` a real array and `starred` a real boolean
    // so the renderer needs no `?? []` / `?? false`.
    dailyTasks: blob.dailyTasks.map((m) => ({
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
      dailyTasks: state.dailyTasks,
      notes: state.notes,
      sessionStartedAt: state.sessionStartedAt,
    });
}
