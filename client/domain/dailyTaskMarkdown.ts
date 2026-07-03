// DailyTask content predicate (right-pane Daily tasks list, end-of-day export).
//
// Daily tasks have no per-task Markdown files: at end of day each is inlined into
// the day's `daily/<date>/YYYYMMDD.md` log (SPEC#daily-tasks), so there is no
// serializer here. This module holds only the shared "does it carry content?"
// test used both by the daily-log export (to decide which tasks get a `###`
// subsection) and by the Daily tasks list (to flag rows that have notes/comments).

import type { DailyTask } from "./types";

// True when a daily task carries durable **human** content worth recording — a
// non-blank `notes` body or at least one comment (`tags` / `done` alone don't
// count, and neither do the auto system milestones interleaved in `logs[]`: a
// daily task merely checked off shouldn't earn a `###` subsection just for its
// "Completed daily task" line). The end-of-day export inlines a subsection only
// for tasks that pass this; the Daily tasks list uses it to flag rows that have
// notes/comments.
export function dailyTaskHasContent(
  dailyTask: Pick<DailyTask, "notes" | "logs">,
): boolean {
  return (
    dailyTask.notes.trim() !== "" ||
    dailyTask.logs.some((e) => e.kind !== "system")
  );
}
