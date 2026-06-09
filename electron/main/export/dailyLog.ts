// Daily activity-log export (PLAN-ACTIVITY Phase C, SPEC §3.7 / §5.10 / §8;
// rewired by PLAN-UNIFIED-LOG §6 onto the unified `logs[]`).
//
// On end-of-day, render the day's record to a single Obsidian daily-note-style
// file, then the caller clears that day's `logs` / `meetings`. The file is
// sectioned (not a single flat list):
//
//   # YYYY-MM-DD
//   <daily notes>  — the day's free-form prose (PLAN-DAILY-NOTES), emitted
//                    verbatim before the sections when non-empty; omitted entirely
//                    when the day's `notes` document is empty
//   ## Created     — items created today, as Obsidian wikilinks
//   ## Completed   — items marked Done today, as Obsidian wikilinks
//   ## Meetings    — the day's meetings, as Obsidian wikilinks to their files
//   ## Activity    — the full chronological timeline (user notes + system lines),
//                    each entry prefixed with its local time of day
//
// Created / Completed are derived from the session's **system** log entries
// (`item.created` / `item.done`); links use `[[stem|title]]` wikilinks resolved
// from the live item by `link.id` (falling back to the entry's `subjectTitle`
// when the item is gone — created and deleted the same day). The Activity section
// keeps the whole session timeline (`buildTimeline`), so a Created/Done line
// appears both in its section and inline. Meetings link the per-meeting files the
// EOD pipeline mirrors alongside this log. One-way (SPEC §1) — reading back is a
// non-goal.
//
// `logs` holds exactly one session (cleared every end-of-day, PLAN-WORKDAY §2),
// so there is no calendar-day filter — a session crossing midnight is exported
// whole. `day` is the working day (from the persisted session): it only names the
// `# heading` and the filename, never scopes the content.

import { buildTimeline } from "../../../client/domain/timeline";
import type {
  Item,
  LogEntry,
  LogType,
  Meeting,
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

// One Markdown block per timeline entry: a time-prefixed bullet. System lines get
// a ✓ marker and their pre-rendered `message`; user notes render their (possibly
// multi-line) body with continuation lines indented under the bullet.
function entryToMarkdown(entry: LogEntry): string {
  const time = timeOfDay(entry.createdAt);
  if (entry.kind === "system") {
    return `- ${time} ✓ ${entry.message}`;
  }
  const lines = entry.body.trimEnd().split("\n");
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

// One "Created" / "Completed" row, sourced from the day's system log entries of
// the given `type`: a `[[stem|title]]` wikilink (aliased so only the title shows)
// to the subject item's per-item file when the item still exists, else the bare
// `subjectTitle` (an item created and deleted on the same day has no file to
// link). `linkTarget` resolves the wikilink stem from a live item (the caller
// wires it to `vault.itemLinkTarget`).
function itemRows(
  logs: LogEntry[],
  type: LogType,
  items: Item[],
  linkTarget: (item: Item) => string,
): string[] {
  const byId = new Map(items.map((it) => [it.id, it] as const));
  return logs
    .filter(
      (e): e is Extract<LogEntry, { kind: "system" }> =>
        e.kind === "system" && e.type === type,
    )
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
    )
    .map((e) => {
      const item = e.link?.kind === "item" ? byId.get(e.link.id) : undefined;
      return item
        ? `- [[${linkTarget(item)}|${aliasText(item.title)}]]`
        : `- ${e.subjectTitle ?? ""}`;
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
  items: Item[],
  meetings: Meeting[],
  notes: string,
  filePath: string,
  linkTarget: (item: Item) => string,
  meetingLinkTarget: (meeting: Meeting) => string,
  day: Date = new Date(),
): Promise<number> {
  const dayKey = localDayKey(day);
  const timeline = buildTimeline(logs);

  const body: string[] = [`# ${dayKey}`, ""];

  // The day's free-form notes as lede prose (PLAN-DAILY-NOTES §6): emitted
  // verbatim before the auto-generated sections when non-empty, omitted entirely
  // (no heading, no placeholder) when empty so an unused day's file stays clean.
  const trimmedNotes = notes.trim();
  if (trimmedNotes !== "") body.push(trimmedNotes, "");

  pushSection(
    body,
    "Created",
    itemRows(logs, "item.created", items, linkTarget),
  );
  pushSection(
    body,
    "Completed",
    itemRows(logs, "item.done", items, linkTarget),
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
