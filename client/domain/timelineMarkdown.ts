// Serialize an activity-log timeline (the unified `logs[]`) to plain Markdown —
// one time-prefixed bullet per entry. Shared by the end-of-day daily-log export
// (the `## Activity` section, electron/main/export/dailyLog.ts) and the renderer's
// "copy to clipboard" action on the activity-log header (ActivityLog.tsx). Pure TS,
// so both the Electron main process and the React renderer import it.

import type { LogEntry } from "./types";

// Local time of day (HH:MM) for an instant — the per-entry bullet prefix.
function timeOfDay(iso: string): string {
  const d = new Date(iso);
  const h = `${d.getHours()}`.padStart(2, "0");
  const m = `${d.getMinutes()}`.padStart(2, "0");
  return `${h}:${m}`;
}

// One Markdown block per timeline entry: a time-prefixed bullet. System lines get
// a ℹ️ marker and their pre-rendered `message`; user notes render their (possibly
// multi-line) body with continuation lines indented under the bullet.
export function entryToMarkdown(entry: LogEntry): string {
  const time = timeOfDay(entry.createdAt);
  if (entry.kind === "system") {
    return `- ${time} ℹ️ ${entry.message}`;
  }
  const lines = entry.body.trimEnd().split("\n");
  const [first = "", ...rest] = lines;
  const head = `- ${time} ${first}`;
  if (rest.length === 0) return head;
  // Indent continuation lines so the whole note stays under its bullet.
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

// Serialize a whole timeline to Markdown (newline-joined bullets). Empty input
// yields an empty string. The caller supplies the entries already ordered (both
// the daily-log export and the renderer pass a `buildTimeline`-sorted list).
export function serializeTimeline(entries: LogEntry[]): string {
  return entries.map(entryToMarkdown).join("\n");
}
