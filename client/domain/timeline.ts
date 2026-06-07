// Activity-log timeline (PLAN-UNIFIED-LOG §4.3): filter the unified `logs[]` to
// one local calendar day and sort it. Both user and system lines live in the same
// array, so there is no merge, no `events`, no `meetings`, and no title lookup —
// `buildTimeline` only day-scopes and orders. Pure TS — both the renderer and the
// Electron main process import it, so the result is "the same in every mode" and
// is unit-tested without React/Electron.

import type { LogEntry } from "./types";

// Local calendar-day key (YYYY-MM-DD) for an instant, in the host's local time.
// The timeline "day" is a local calendar day, independent of the `today`
// horizon (SPEC §5.10).
export function localDayKey(d: Date): string {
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

// Filter `logs` to one local calendar day and sort ascending by `createdAt`
// (newest at the bottom, matching the UI). Ties keep array (insertion) order via
// a stable sort — because everything is in one append-ordered array, no numeric
// ordinal is needed for determinism.
//
// Day-scoping note: the blob holds only the current day's `logs` (cleared on
// end-of-day, §3.7 / PLAN-UNIFIED-LOG §5), so this day filter is a safety net
// rather than the primary scoper.
export function buildTimeline(
  logs: LogEntry[],
  opts: BuildTimelineOptions = {},
): LogEntry[] {
  const day = opts.day ?? new Date();
  const dayKey = localDayKey(day);

  return logs
    .filter((e) => localDayKey(new Date(e.createdAt)) === dayKey)
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
    );
}
