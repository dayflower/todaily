// MeetingItem → Markdown (right-pane Meetings list, end-of-day mirror).
//
// A pure-TS serializer for the per-meeting Markdown files the end-of-day pipeline
// writes under `meeting/YYYYMM/<created> <title>.md`. Mirrors itemMarkdown.ts in
// spirit (hand-rolled frontmatter, no YAML dep) but is **one-way**: meeting files
// are an Obsidian-facing export of the day's notes, never read back into the
// day-scoped list (cleared at EOD), so there is no `parseMeeting`. `id` is the
// canonical identity; the filename is a human convenience (vault.ts).

import { commentToMarkdown, emitString, emitTags } from "./markdownCodec";
import type { MeetingItem } from "./types";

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
