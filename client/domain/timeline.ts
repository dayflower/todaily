// Activity-log timeline: merge user notes (`logs`) with the curated milestone
// events (`events`) into one time-ordered, day-scoped view (SPEC §3.5 "Timeline
// surface", §5.10). Pure TS — both the renderer and the Electron main process
// import it, so the merge is "the same in every mode" and is unit-tested
// without React/Electron.
//
// `events` now holds only curated milestones (PLAN-FILE-STORAGE Phase 1), so
// `isCuratedEvent` is effectively a no-op filter — kept as the single place that
// names which events surface as system messages.

import type { ItemEvent } from "./events";
import type { Item, LogEntry, TimelineEntry } from "./types";

// Every curated event surfaces as a timeline system message — `curatedEvents`
// (events.ts) only ever produces the four milestones, so this is now a
// near-tautology, kept as the single place that names "what surfaces".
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
// title the `created` / `deleted` event itself carries (events.ts puts it in
// `newValue` / `oldValue`), then to the id. Keeping this here lets `eventToText`
// stay pure (no lookups of its own).
export function makeTitleLookup(
  items: Item[],
  events: ItemEvent[],
): (itemId: string) => string {
  const live = new Map<string, string>();
  for (const it of items) live.set(it.id, it.title);

  // Title carried on the milestone events themselves, for items dropped from
  // `items` (deleted). Walk in id (insertion) order so a later event wins.
  const fromEvents = new Map<string, string>();
  for (const ev of events) {
    if (ev.field === "created" && ev.newValue !== null) {
      fromEvents.set(ev.itemId, ev.newValue);
    } else if (ev.field === "deleted" && ev.oldValue !== null) {
      fromEvents.set(ev.itemId, ev.oldValue);
    }
  }

  return (itemId: string): string =>
    live.get(itemId) ?? fromEvents.get(itemId) ?? itemId;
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
// Day-scoping note: the blob holds only the current day's `logs` AND `events`
// (both cleared on end-of-day, §3.7 / PLAN-FILE-STORAGE Phase 5), so this day
// filter is now a safety net rather than the primary scoper for either stream.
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
