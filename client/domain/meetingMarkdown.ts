// MeetingItem → Markdown (right-pane Meetings list, end-of-day mirror).
//
// A pure-TS serializer for the per-meeting Markdown files the end-of-day pipeline
// writes under `meeting/YYYYMM/<created> <title>.md`. Mirrors itemMarkdown.ts in
// spirit (hand-rolled frontmatter, no YAML dep) but is **one-way**: meeting files
// are an Obsidian-facing export of the day's notes, never read back into the
// day-scoped list (cleared at EOD), so there is no `parseMeeting`. `id` is the
// canonical identity; the filename is a human convenience (vault.ts).

import { emitString, emitTags, entryToMarkdown } from "./markdownCodec";
import type { MeetingItem } from "./types";

// True when a meeting carries durable **human** content worth recording — a
// non-blank `notes` body or at least one comment (`tags` / `done` alone don't
// count, and neither do the auto system milestones now interleaved in `logs[]`:
// a meeting merely checked off shouldn't spawn a file just for its "Completed
// meeting" line). The end-of-day mirror skips writing a file for meetings that
// fail this, and the Meetings list uses it to flag rows that have notes/comments.
export function meetingHasContent(
  meeting: Pick<MeetingItem, "notes" | "logs">,
): boolean {
  return (
    meeting.notes.trim() !== "" || meeting.logs.some((e) => e.kind !== "system")
  );
}

export function serializeMeeting(meeting: MeetingItem): string {
  const frontmatter = [
    "---",
    `id: ${meeting.id}`,
    `title: ${emitString(meeting.title)}`,
    `done: ${meeting.done}`,
    `completedAt: ${meeting.completedAt === null ? "null" : meeting.completedAt}`,
    `starred: ${meeting.starred}`,
    `tags: ${emitTags(meeting.tags)}`,
    `createdAt: ${meeting.createdAt}`,
    `updatedAt: ${meeting.updatedAt}`,
    "---",
  ].join("\n");

  const logs = meeting.logs.map(entryToMarkdown).join("\n");

  return [
    frontmatter,
    "",
    "## Notes",
    "",
    meeting.notes,
    "",
    "## Comments",
    "",
    logs,
    "",
  ].join("\n");
}
