// DailyTask → Markdown (right-pane Daily tasks list, end-of-day mirror).
//
// A pure-TS serializer for the per-daily-task Markdown files the end-of-day pipeline
// writes under `dailyTask/YYYYMM/<created> <title>.md`. Mirrors itemMarkdown.ts in
// spirit (hand-rolled frontmatter, no YAML dep) but is **one-way**: dailyTask files
// are an Obsidian-facing export of the day's notes, never read back into the
// day-scoped list (cleared at EOD), so there is no `parseDailyTask`. `id` is the
// canonical identity; the filename is a human convenience (vault.ts).

import { emitString, emitTags, entryToMarkdown } from "./markdownCodec";
import type { DailyTask } from "./types";

// True when a daily task carries durable **human** content worth recording — a
// non-blank `notes` body or at least one comment (`tags` / `done` alone don't
// count, and neither do the auto system milestones now interleaved in `logs[]`:
// a daily task merely checked off shouldn't spawn a file just for its "Completed
// dailyTask" line). The end-of-day mirror skips writing a file for dailyTasks that
// fail this, and the Daily tasks list uses it to flag rows that have notes/comments.
export function dailyTaskHasContent(
  dailyTask: Pick<DailyTask, "notes" | "logs">,
): boolean {
  return (
    dailyTask.notes.trim() !== "" ||
    dailyTask.logs.some((e) => e.kind !== "system")
  );
}

export function serializeDailyTask(dailyTask: DailyTask): string {
  const frontmatter = [
    "---",
    `id: ${dailyTask.id}`,
    `title: ${emitString(dailyTask.title)}`,
    `done: ${dailyTask.done}`,
    `completedAt: ${dailyTask.completedAt === null ? "null" : dailyTask.completedAt}`,
    `starred: ${dailyTask.starred}`,
    `tags: ${emitTags(dailyTask.tags)}`,
    `createdAt: ${dailyTask.createdAt}`,
    `updatedAt: ${dailyTask.updatedAt}`,
    "---",
  ].join("\n");

  const logs = dailyTask.logs.map(entryToMarkdown).join("\n");

  return [
    frontmatter,
    "",
    "## Notes",
    "",
    dailyTask.notes,
    "",
    "## Comments",
    "",
    logs,
    "",
  ].join("\n");
}
