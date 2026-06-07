// Curated milestone events (SPEC §3.5).
//
// The full-field audit log was dropped (PLAN-FILE-STORAGE Phase 1): the only
// events ever produced are the four curated milestones the timeline surfaces,
// emitted directly at the mutation point with no full diff. Both MemoryStore
// and the Electron main `service` call `curatedEvents`, so "same behavior in
// every mode" holds. Pure TS — shared across the renderer/main bundles.
//
// Events are day-scoped like `logs[]`: the blob only ever holds the current
// day's events (cleared on end-of-day alongside `logs`, PLAN-FILE-STORAGE
// Phase 5). `timeline.ts`'s day filter is a safety net, not the primary scoper.

import type { Item } from "./types";

// The four curated milestone fields. `created` / `deleted` fire unconditionally
// on insert / delete; `status` fires only on → done, `horizon` only on →
// archived (see `curatedEvents`). There is no longer a per-field diff.
export type ItemEventField = "created" | "deleted" | "status" | "horizon";

export interface ItemEvent {
  id: number; // monotonic
  itemId: string;
  field: ItemEventField;
  // For `created` / `deleted` these carry the item's **title** (so the timeline
  // can resolve a deleted item's title without a separate audit trail); for
  // `status` / `horizon` they carry the previous / new scalar value.
  oldValue: string | null;
  newValue: string | null;
  at: string; // ISO 8601
}

// Monotonic id source. Kept module-local; a store that persists events should
// `seedEventId(maxExistingId)` after load so ids stay unique across a reload.
let lastEventId = 0;

export function seedEventId(from: number): void {
  if (from > lastEventId) lastEventId = from;
}

function nextEventId(): number {
  lastEventId += 1;
  return lastEventId;
}

// Emit the curated milestone events a `prev` → `next` change produced, stamped
// `at`. Only milestones surface — no general field diff:
//
// - prev null, next present → one `created`, carrying the title in `newValue`.
// - prev present, next null → one `deleted`, carrying the title in `oldValue`.
// - both present → a `status` event iff the item just became `done`, and a
//   `horizon` event iff it just became `archived`. Nothing else.
export function curatedEvents(
  prev: Item | null,
  next: Item | null,
  at: string,
): ItemEvent[] {
  if (!prev && next) {
    return [
      {
        id: nextEventId(),
        itemId: next.id,
        field: "created",
        oldValue: null,
        newValue: next.title,
        at,
      },
    ];
  }

  if (prev && !next) {
    return [
      {
        id: nextEventId(),
        itemId: prev.id,
        field: "deleted",
        oldValue: prev.title,
        newValue: null,
        at,
      },
    ];
  }

  if (!prev || !next) return [];

  const events: ItemEvent[] = [];

  if (next.status === "done" && prev.status !== "done") {
    events.push({
      id: nextEventId(),
      itemId: next.id,
      field: "status",
      oldValue: prev.status,
      newValue: next.status,
      at,
    });
  }

  if (next.horizon === "archived" && prev.horizon !== "archived") {
    events.push({
      id: nextEventId(),
      itemId: next.id,
      field: "horizon",
      oldValue: prev.horizon,
      newValue: next.horizon,
      at,
    });
  }

  return events;
}
