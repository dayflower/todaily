// Activity-log timeline (PLAN-UNIFIED-LOG §4.3, simplified by PLAN-WORKDAY §3.2):
// order the unified `logs[]` for display. Both user and system lines live in the
// same array, so there is no merge, no `events`, no `meetings`, and no title
// lookup — `buildTimeline` only sorts. `logs` is cleared every end-of-day and the
// working day is now derived from the persisted session (PLAN-WORKDAY), so the
// blob holds exactly one session's worth of entries — no calendar-day filter is
// needed (it would actively drop a session that crossed midnight). Pure TS — both
// the renderer and the Electron main process import it, so the result is "the same
// in every mode" and is unit-tested without React/Electron.

import type { LogEntry } from "./types";

// Sort `logs` ascending by `createdAt` (newest at the bottom, matching the UI).
// Ties keep array (insertion) order via a stable sort — because everything is in
// one append-ordered array, no numeric ordinal is needed for determinism.
//
// No day-scoping: the blob holds exactly one session's `logs` (cleared on
// end-of-day, §3.7 / PLAN-WORKDAY §2), so a session crossing midnight stays whole.
export function buildTimeline(logs: LogEntry[]): LogEntry[] {
  return [...logs].sort((a, b) =>
    a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
  );
}
