// Full-field audit log (SPEC §3.5).
//
// This is the single most important *new* piece of the migration: both
// LocalStore and the Electron main `service` call `diffItem`, so "same behavior
// in every mode" holds. Pure TS — shared across the renderer/main bundles.

import type { Item } from "./types";

// Scalar fields that emit one `field` event per change on update (SPEC §3.5).
// `wiki` and `comments` are intentionally excluded — the spec lists only these.
// Tags are handled separately as granular tag_added/tag_removed events.
export const ITEM_EVENT_FIELDS = [
  "title",
  "detail",
  "status",
  "horizon",
  "starred",
  "size",
  "parentId",
] as const;

type DiffField = (typeof ITEM_EVENT_FIELDS)[number];

export type ItemEventField =
  | "created"
  | "deleted"
  | DiffField
  | "tag_added"
  | "tag_removed";

export interface ItemEvent {
  id: number; // monotonic
  itemId: string;
  field: ItemEventField;
  oldValue: string | null; // serialized previous value (null for created/added)
  newValue: string | null; // serialized new value (null for deleted/removed)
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

// Serialize a scalar field value for the log. `null` stays `null` (not "null").
function serialize(value: Item[DiffField]): string | null {
  return value === null ? null : String(value);
}

// Diff `prev` → `next` into the events the change produced, all stamped `at`.
//
// - prev null, next present → a single `created` event (insert).
// - prev present, next null → a single `deleted` event (delete).
// - both present → one event per changed scalar field, plus one
//   `tag_added` / `tag_removed` per added/removed tag.
export function diffItem(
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
        newValue: null,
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
        oldValue: null,
        newValue: null,
        at,
      },
    ];
  }

  if (!prev || !next) return [];

  const events: ItemEvent[] = [];

  for (const field of ITEM_EVENT_FIELDS) {
    const oldValue = serialize(prev[field]);
    const newValue = serialize(next[field]);
    if (oldValue !== newValue) {
      events.push({
        id: nextEventId(),
        itemId: next.id,
        field,
        oldValue,
        newValue,
        at,
      });
    }
  }

  const prevTags = new Set(prev.tags);
  const nextTags = new Set(next.tags);
  for (const tag of next.tags) {
    if (!prevTags.has(tag)) {
      events.push({
        id: nextEventId(),
        itemId: next.id,
        field: "tag_added",
        oldValue: null,
        newValue: tag,
        at,
      });
    }
  }
  for (const tag of prev.tags) {
    if (!nextTags.has(tag)) {
      events.push({
        id: nextEventId(),
        itemId: next.id,
        field: "tag_removed",
        oldValue: tag,
        newValue: null,
        at,
      });
    }
  }

  return events;
}
