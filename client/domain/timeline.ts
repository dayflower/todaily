// Activity-log timeline: merge user notes (`logs`) with the curated subset of
// the item audit log (`events`) into one time-ordered, day-scoped view (SPEC
// §3.5 "Timeline surface", §5.10). Pure TS — both the renderer and the Electron
// main process import it, so the merge is "the same in every mode" and is
// unit-tested without React/Electron.
//
// The full `ItemEvent` log stays an immutable audit trail; this module only
// *views* it, deciding which events surface as system messages.

import type { ItemEvent } from "./events";
import type { Item, LogEntry, TimelineEntry } from "./types";

// The only events that become timeline system messages (SPEC §3.5). Everything
// else (detail/size/tag/parent changes, status changes other than → done, …)
// stays in the audit log but never surfaces here.
export function isCuratedEvent(event: ItemEvent): boolean {
  switch (event.field) {
    case "created":
    case "deleted":
      return true;
    case "status":
      return event.newValue === "done";
    case "horizon":
      return event.newValue === "archived";
    default:
      return false;
  }
}

// Resolve an item's title for a system message. Live items come from `items`;
// a `deleted` event references an item no longer there, so fall back to the
// most recent `title` event's value, then to the id. Keeping this here lets
// `eventToText` stay pure (no lookups of its own).
export function makeTitleLookup(
  items: Item[],
  events: ItemEvent[],
): (itemId: string) => string {
  const live = new Map<string, string>();
  for (const it of items) live.set(it.id, it.title);

  // Last-known title from the audit log, for items dropped from `items`. Walk
  // in id (insertion) order so a later rename wins.
  const lastTitle = new Map<string, string>();
  for (const ev of events) {
    if (ev.field === "title" && ev.newValue !== null) {
      lastTitle.set(ev.itemId, ev.newValue);
    }
  }

  return (itemId: string): string =>
    live.get(itemId) ?? lastTitle.get(itemId) ?? itemId;
}

// Render a curated event into its human-readable system-message line. No emoji
// or time prefix — those are presentation concerns added by the UI / export.
export function eventToText(event: ItemEvent, title: string): string {
  switch (event.field) {
    case "created":
      return `Created '${title}'`;
    case "deleted":
      return `Deleted '${title}'`;
    case "status": // curated only when newValue === "done"
      return `Marked '${title}' as Done`;
    case "horizon": // curated only when newValue === "archived"
      return `Archived '${title}'`;
    default:
      return `Updated '${title}'`;
  }
}

// Local calendar-day key (YYYY-MM-DD) for an instant, in the host's local time.
// The timeline "day" is a local calendar day, independent of the `today`
// horizon (SPEC §5.10).
function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export interface BuildTimelineOptions {
  // Reference day; entries on the same local calendar day are kept. Defaults to
  // now (the current day).
  day?: Date;
}

// Merge `logs` + curated `events` into a single time-ordered timeline for one
// local calendar day.
//
//   1. curated events → `event` entries (non-curated skipped),
//   2. logs → `log` entries,
//   3. filter to `day` (local calendar day; default = today),
//   4. sort by `at` ascending — newest at the bottom, matching the UI; ties
//      broken by `ItemEvent.id` / log insertion order for determinism.
//
// Day-scoping note: the blob only holds the current day's `logs` (cleared on
// end-of-day, §3.7), but `events[]` is the full historical audit log — so the
// day filter is *required* for events and effectively a no-op for logs.
export function buildTimeline(
  logs: LogEntry[],
  events: ItemEvent[],
  items: Item[],
  opts: BuildTimelineOptions = {},
): TimelineEntry[] {
  const day = opts.day ?? new Date();
  const dayKey = localDayKey(day);
  const titleOf = makeTitleLookup(items, events);

  const entries: TimelineEntry[] = [];

  for (const event of events) {
    if (!isCuratedEvent(event)) continue;
    entries.push({
      kind: "event",
      at: event.at,
      event,
      itemId: event.itemId,
      text: eventToText(event, titleOf(event.itemId)),
    });
  }

  for (const entry of logs) {
    entries.push({ kind: "log", at: entry.createdAt, entry });
  }

  return entries
    .filter((e) => localDayKey(new Date(e.at)) === dayKey)
    .sort(compareEntries);
}

// Ascending by `at`; ties broken deterministically. Events tie-break by their
// monotonic numeric id; logs keep their relative order (stable sort), and a log
// vs event tie keeps events first (events carry a strict ordinal).
function compareEntries(a: TimelineEntry, b: TimelineEntry): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (a.kind === "event" && b.kind === "event") {
    return a.event.id - b.event.id;
  }
  if (a.kind === "event") return -1;
  if (b.kind === "event") return 1;
  return 0;
}
