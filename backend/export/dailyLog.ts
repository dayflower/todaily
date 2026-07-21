// Daily activity-log export (SPEC#timeline / SPEC#timeline / SPEC#non-goals; rewired onto the unified
// `logs[]`).
//
// On end-of-day, render the day's record to a single Obsidian daily-note-style
// file, then the caller clears that day's `logs` / `dailyTasks`. The file is
// sectioned (not a single flat list):
//
//   # YYYY-MM-DD
//   <daily notes>  — the day's free-form prose, emitted
//                    verbatim before the sections when non-empty; omitted entirely
//                    when the day's `notes` document is empty
//   # YYYY-MM-DD
//   ## Created     — items created today, as Obsidian wikilinks
//   ## Completed   — items marked Done today, as Obsidian wikilinks
//   ## Dropped     — items marked Dropped today, as Obsidian wikilinks
//   ## Daily tasks — a checklist of the day's daily tasks (done state from `done`),
//                    then a `###` subsection inlining the notes/comments of each
//                    task that carries them
//   ## Activity    — the full chronological timeline (user notes + system lines),
//                    each entry prefixed with its local time of day
//
// Created / Completed are derived from the session's **system** log entries
// (`item.created` / `item.done`); links use `[[stem|title]]` wikilinks resolved
// from the live item by `link.id` (falling back to the entry's `subjectTitle`
// when the item is gone — created and deleted the same day). The Activity section
// keeps the whole session timeline (`buildTimeline`), so a Created/Done line
// appears both in its section and inline. Daily tasks are **inlined** here (the
// day's file is their only durable record — there are no per-task files), so this
// section is the daily task export (SPEC#daily-tasks). One-way (SPEC#non-goals) —
// reading back is a non-goal.
//
// `logs` holds exactly one session (cleared every end-of-day),
// so there is no calendar-day filter — a session crossing midnight is exported
// whole. `day` is the working day (from the persisted session): it only names the
// `# heading` and the filename, never scopes the content.

import { dailyTaskHasContent } from "../../client/domain/dailyTaskMarkdown";
import { entryLogToMarkdown } from "../../client/domain/markdownCodec";
import { buildTimeline } from "../../client/domain/timeline";
import { timelineEntryToMarkdown } from "../../client/domain/timelineMarkdown";
import type {
  DailyTask,
  LogEntry,
  LogType,
  TodoItem,
} from "../../client/domain/types";
import { localDayKey } from "../../client/domain/util";
import type { Blobs } from "../store/blobs";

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
  items: TodoItem[],
  linkTarget: (item: TodoItem) => string,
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

// What `exportDailyLog` needs: the day's streams plus where and how to write.
export interface ExportDailyLogOptions {
  blobs: Blobs;
  logs: LogEntry[];
  items: TodoItem[];
  dailyTasks: DailyTask[];
  // The day's free-form notes document, emitted verbatim as lede prose.
  notes: string;
  // The blob key to write — the caller owns the key convention (under the
  // vault that is `daily/<date>/YYYYMMDD.md`).
  dailyKey: string;
  // Resolve the wikilink stem for a live item (wired to `vault.itemLinkTarget`).
  linkTarget: (item: TodoItem) => string;
  // The working day; names the `# heading` and defaults to now.
  day?: Date;
}

// Render the day's record to `dailyKey` via `blobs` (written atomically by the
// backend) and return the number of timeline entries written (the Activity
// section's size, used for the export summary). The file's `# heading` stays
// the readable `YYYY-MM-DD` day key.
export async function exportDailyLog({
  blobs,
  logs,
  items,
  dailyTasks,
  notes,
  dailyKey,
  linkTarget,
  day = new Date(),
}: ExportDailyLogOptions): Promise<number> {
  const dayKey = localDayKey(day);
  const timeline = buildTimeline(logs);

  const body: string[] = [`# ${dayKey}`, ""];

  // The day's free-form notes as lede prose: emitted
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
    "Dropped",
    itemRows(logs, "item.dropped", items, linkTarget),
  );
  // Daily tasks are inlined (no per-task files): a checklist of every daily task
  // with its done state, then a `###` subsection for each that carries notes or
  // comments. The day's file is their only durable record (SPEC#daily-tasks).
  body.push("## Daily tasks", "");
  if (dailyTasks.length === 0) {
    body.push("_None._", "");
  } else {
    for (const m of dailyTasks) {
      body.push(`- [${m.done ? "x" : " "}] ${aliasText(m.title)}`);
    }
    body.push("");
    for (const m of dailyTasks) {
      if (!dailyTaskHasContent(m)) continue;
      body.push(`### ${m.title}`, "");
      const trimmed = m.notes.trim();
      if (trimmed !== "") body.push(trimmed, "");
      // The whole `logs[]` (human comments + interleaved system milestones),
      // serialized like a per-entity Comments section (markdownCodec).
      if (m.logs.length > 0) {
        for (const e of m.logs) body.push(entryLogToMarkdown(e));
        body.push("");
      }
    }
  }

  body.push("## Activity", "");
  if (timeline.length === 0) {
    body.push("_No activity._");
  } else {
    for (const entry of timeline) body.push(timelineEntryToMarkdown(entry));
  }

  await blobs.write(dailyKey, `${body.join("\n")}\n`);
  return timeline.length;
}
