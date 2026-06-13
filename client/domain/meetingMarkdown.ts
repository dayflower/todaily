// MeetingItem → Markdown (right-pane Meetings list, end-of-day mirror).
//
// A pure-TS serializer for the per-meeting Markdown files the end-of-day pipeline
// writes under `meeting/YYYYMM/<created> <title>.md`. Mirrors itemMarkdown.ts in
// spirit (hand-rolled frontmatter, no YAML dep) but is **one-way**: meeting files
// are an Obsidian-facing export of the day's notes, never read back into the
// day-scoped list (cleared at EOD), so there is no `parseMeeting`. `id` is the
// canonical identity; the filename is a human convenience (vault.ts).

import type { CommentEntry, MeetingItem } from "./types";

// True when a meeting carries durable content worth recording — a non-blank
// `notes` body or at least one comment (`tags` / `done` alone don't count). The
// end-of-day mirror skips writing a file for meetings that fail this (a bare
// title isn't worth a file), and the Meetings list uses it to flag rows that
// have notes/comments.
export function meetingHasContent(
  meeting: Pick<MeetingItem, "notes" | "comments">,
): boolean {
  return meeting.notes.trim() !== "" || meeting.comments.length > 0;
}

// Quote a frontmatter string value when leaving it bare would be ambiguous or
// break the `key: value` grammar — same rule (and JSON escaping) as itemMarkdown.
function needsQuote(s: string): boolean {
  return (
    s === "" ||
    s === "null" ||
    s === "true" ||
    s === "false" ||
    /^\s|\s$/.test(s) ||
    /[:#"\n[\]]/.test(s) ||
    /^-?\d/.test(s)
  );
}

function emitString(s: string): string {
  return needsQuote(s) ? JSON.stringify(s) : s;
}

// A tag is quoted when it would confuse the `[a, b]` grammar (mirrors
// itemMarkdown.ts's `emitTag`); the array is emitted inline as `[a, b]`.
function emitTags(tags: string[]): string {
  const emit = (s: string) =>
    s === "" || /[,\]\s"]/.test(s) ? JSON.stringify(s) : s;
  return `[${tags.map(emit).join(", ")}]`;
}

// `- <ISO createdAt> <body>`, multi-line bodies indented two spaces under the
// bullet (same continuation rule as itemMarkdown.ts / dailyLog.ts).
function commentToMarkdown(c: CommentEntry): string {
  const [first = "", ...rest] = c.body.split("\n");
  const head = `- ${c.createdAt} ${first}`;
  if (rest.length === 0) return head;
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

export function serializeMeeting(meeting: MeetingItem): string {
  const frontmatter = [
    "---",
    `id: ${meeting.id}`,
    `title: ${emitString(meeting.title)}`,
    `done: ${meeting.done}`,
    `completedAt: ${meeting.completedAt === null ? "null" : meeting.completedAt}`,
    `tags: ${emitTags(meeting.tags)}`,
    `createdAt: ${meeting.createdAt}`,
    `updatedAt: ${meeting.updatedAt}`,
    "---",
  ].join("\n");

  const comments = meeting.comments.map(commentToMarkdown).join("\n");

  return [
    frontmatter,
    "",
    "## Notes",
    "",
    meeting.notes,
    "",
    "## Comments",
    "",
    comments,
    "",
  ].join("\n");
}
