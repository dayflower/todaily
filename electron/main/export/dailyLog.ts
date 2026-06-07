// Daily activity-log export (PLAN-ACTIVITY Phase C, SPEC §3.7 / §5.10 / §8).
//
// On end-of-day, render the day's record to a single Obsidian daily-note-style
// file, then the caller clears that day's `logs` / `events`. The file is now
// sectioned (not a single flat list):
//
//   # YYYY-MM-DD
//   ## Created     — items created today, as Obsidian wikilinks
//   ## Completed   — items marked Done today, as Obsidian wikilinks
//   ## Meetings    — the day's meetings, as Obsidian wikilinks to their files
//   ## Activity    — the full chronological timeline (notes + curated events),
//                    each entry prefixed with its local time of day
//
// Created / Completed are derived from the day's curated events; links use
// `[[stem]]` wikilinks (resolved by filename across the vault). The Activity
// section keeps the whole merged timeline (`buildTimeline`), so a Created/Done
// milestone appears both in its section and inline. Meetings link the per-meeting
// files the EOD pipeline mirrors alongside this log. One-way (SPEC §1) — reading
// back is a non-goal.

import type { ItemEvent } from "../../../client/domain/events";
import {
  buildTimeline,
  makeTitleLookup,
} from "../../../client/domain/timeline";
import type {
  Item,
  LogEntry,
  Meeting,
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
  if (entry.kind === "event" || entry.kind === "meeting-event") {
    return `- ${time} ✓ ${entry.text}`;
  }
  const lines = entry.entry.body.trimEnd().split("\n");
  const [first = "", ...rest] = lines;
  const head = `- ${time} ${first}`;
  if (rest.length === 0) return head;
  // Indent continuation lines so the whole note stays under its bullet.
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

// Alias text for an Obsidian `[[stem|alias]]` wikilink: flatten newlines and
// neutralize `]` / `|`, which would otherwise close the link or split the alias.
function aliasText(title: string): string {
  return title.replace(/\n/g, " ").replace(/]/g, ")").replace(/\|/g, "/");
}

// One "Created" / "Completed" row: a `[[stem|title]]` wikilink (aliased so only
// the title shows) to the item's per-item file when the item still exists, else
// the bare title (an item created and deleted on the same day has no file to
// link). `linkTarget` resolves the wikilink stem from a live item (the caller
// wires it to `vault.itemLinkTarget`).
function itemRows(
  events: ItemEvent[],
  match: (e: ItemEvent) => boolean,
  items: Item[],
  titleOf: (itemId: string) => string,
  linkTarget: (item: Item) => string,
): string[] {
  const byId = new Map(items.map((it) => [it.id, it] as const));
  return events
    .filter(match)
    .sort((a, b) => (a.at === b.at ? a.id - b.id : a.at < b.at ? -1 : 1))
    .map((e) => {
      const item = byId.get(e.itemId);
      return item
        ? `- [[${linkTarget(item)}|${aliasText(item.title)}]]`
        : `- ${titleOf(e.itemId)}`;
    });
}

// Append a `## heading` section followed by its rows (or a `_None._` placeholder
// when empty), keeping a trailing blank line so sections stay visually separated.
function pushSection(body: string[], heading: string, rows: string[]): void {
  body.push(`## ${heading}`, "");
  if (rows.length === 0) body.push("_None._");
  else body.push(...rows);
  body.push("");
}

// Render the day's record to the resolved `filePath` (its directory is created
// if needed; written atomically) and return the number of timeline entries
// written (the Activity section's size, used for the export summary). The caller
// owns the path convention — under the vault that is `daily/YYYYMM/
// YYYYMMDD.md` (PLAN-FILE-STORAGE §8). The file's `# heading` stays the readable
// `YYYY-MM-DD` day key.
export async function exportDailyLog(
  logs: LogEntry[],
  events: ItemEvent[],
  items: Item[],
  meetings: Meeting[],
  filePath: string,
  linkTarget: (item: Item) => string,
  meetingLinkTarget: (meeting: Meeting) => string,
  day: Date = new Date(),
): Promise<number> {
  const dayKey = localDayKey(day);
  const timeline = buildTimeline(logs, events, items, { day, meetings });
  const titleOf = makeTitleLookup(items, events);

  // Scope the section sources to the day, matching the timeline's day filter
  // (in production `events` already holds only today's, but stay robust).
  const dayEvents = events.filter(
    (e) => localDayKey(new Date(e.at)) === dayKey,
  );

  const body: string[] = [`# ${dayKey}`, ""];

  pushSection(
    body,
    "Created",
    itemRows(
      dayEvents,
      (e) => e.field === "created",
      items,
      titleOf,
      linkTarget,
    ),
  );
  pushSection(
    body,
    "Completed",
    itemRows(
      dayEvents,
      (e) => e.field === "status" && e.newValue === "done",
      items,
      titleOf,
      linkTarget,
    ),
  );
  pushSection(
    body,
    "Meetings",
    // Each meeting links its mirrored file via a `[[stem|title]]` wikilink
    // (aliased so only the title shows), matching the Created/Completed rows.
    meetings.map((m) => `- [[${meetingLinkTarget(m)}|${aliasText(m.title)}]]`),
  );

  body.push("## Activity", "");
  if (timeline.length === 0) {
    body.push("_No activity._");
  } else {
    for (const entry of timeline) body.push(entryToMarkdown(entry));
  }

  await atomicWrite(filePath, `${body.join("\n")}\n`);
  return timeline.length;
}
