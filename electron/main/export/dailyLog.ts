// Daily activity-log export (PLAN-ACTIVITY Phase C, SPEC §3.7 / §5.10 / §8).
//
// On end-of-day, render the day's timeline (user notes + curated item events,
// merged via the shared `buildTimeline`) to a single Obsidian daily-note-style
// `YYYY-MM-DD.md` file, then the caller clears that day's `logs`. This is the
// first cut: a flat, chronological list, each entry prefixed with its local
// time of day. Richer grouping/threading is deferred (SPEC §8). One-way
// (SPEC §1) — reading these files back is a non-goal.

import type { ItemEvent } from "../../../client/domain/events";
import { buildTimeline } from "../../../client/domain/timeline";
import type {
  Item,
  LogEntry,
  TimelineEntry,
} from "../../../client/domain/types";
import { atomicWrite } from "../store/atomicWrite";

// Local calendar-day key (YYYY-MM-DD) for the filename — mirrors timeline.ts's
// internal `localDayKey`, kept local so this module stays self-contained.
function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Local time of day (HH:MM) for an instant — the per-entry prefix.
function timeOfDay(iso: string): string {
  const d = new Date(iso);
  const h = `${d.getHours()}`.padStart(2, "0");
  const m = `${d.getMinutes()}`.padStart(2, "0");
  return `${h}:${m}`;
}

// One Markdown block per timeline entry: a time-prefixed bullet. System messages
// (curated events) get a ✓ marker; user notes render their (possibly multi-line)
// body with continuation lines indented under the bullet.
function entryToMarkdown(entry: TimelineEntry): string {
  const time = timeOfDay(entry.at);
  if (entry.kind === "event") {
    return `- ${time} ✓ ${entry.text}`;
  }
  const lines = entry.entry.body.trimEnd().split("\n");
  const [first = "", ...rest] = lines;
  const head = `- ${time} ${first}`;
  if (rest.length === 0) return head;
  // Indent continuation lines so the whole note stays under its bullet.
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

// Render the day's timeline to the resolved `filePath` (its directory is created
// if needed; written atomically) and return the number of timeline entries
// written. The caller owns the path convention — under the vault that is
// `daily/YYYY/MM/DD/YYYYMMDD.md` (PLAN-FILE-STORAGE §8). The file's `# heading`
// stays the readable `YYYY-MM-DD` day key.
export async function exportDailyLog(
  logs: LogEntry[],
  events: ItemEvent[],
  items: Item[],
  filePath: string,
  day: Date = new Date(),
): Promise<number> {
  const dayKey = localDayKey(day);
  const timeline = buildTimeline(logs, events, items, { day });

  const body: string[] = [`# ${dayKey}`, ""];
  if (timeline.length === 0) {
    body.push("_No activity._");
  } else {
    for (const entry of timeline) body.push(entryToMarkdown(entry));
  }

  await atomicWrite(filePath, `${body.join("\n")}\n`);
  return timeline.length;
}
