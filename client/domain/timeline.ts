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
import type { Item, LogEntry, Meeting, TimelineEntry } from "./types";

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

// The system-message line for a completed meeting (the row's checkbox). Kept
// here beside `eventToText` so all timeline wording lives in one place.
export function meetingEventToText(title: string): string {
  return `Completed meeting '${title}'`;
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
  // Day-scoped meetings — each with a `completedAt` surfaces as a `meeting-event`
  // system message (derived, no separate event stream). Omitted by callers that
  // don't track meetings (e.g. older tests).
  meetings?: Meeting[];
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

  for (const meeting of opts.meetings ?? []) {
    if (!meeting.completedAt) continue;
    entries.push({
      kind: "meeting-event",
      at: meeting.completedAt,
      meetingId: meeting.id,
      text: meetingEventToText(meeting.title),
    });
  }

  for (const entry of logs) {
    entries.push({ kind: "log", at: entry.createdAt, entry });
  }

  return entries
    .filter((e) => localDayKey(new Date(e.at)) === dayKey)
    .sort(compareEntries);
}

// Ascending by `at`; ties broken deterministically. On an equal timestamp,
// system messages sort before user notes (item events first, then meeting
// events), then logs; item-event ties break by their monotonic numeric id, and
// everything else keeps its relative order (stable sort).
function rank(entry: TimelineEntry): number {
  switch (entry.kind) {
    case "event":
      return 0;
    case "meeting-event":
      return 1;
    default:
      return 2; // log
  }
}

function compareEntries(a: TimelineEntry, b: TimelineEntry): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.kind === "event" && b.kind === "event") {
    return a.event.id - b.event.id;
  }
  return 0;
}
