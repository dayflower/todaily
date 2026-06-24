// Per-dailyTask Markdown file IO (right-pane Daily tasks list, end-of-day mirror).
//
// Writes the `dailyTask/YYYYMM/<created> <title>.md` files via the pure
// `serializeDailyTask` (client/domain/dailyTaskMarkdown.ts) over the `Blobs`
// abstraction. One-way: dailyTasks are day-scoped and never read back into the
// list (cleared at EOD), so there is only a writer — the file is an Obsidian-
// facing export of the day's notes. A given day's dailyTask is written once (at
// EOD) to its creation-month-pinned key, so no stale-rename cleanup is needed.

import { serializeDailyTask } from "../../client/domain/dailyTaskMarkdown";
import type { DailyTask } from "../../client/domain/types";
import type { Blobs } from "./blobs";
import type { Vault } from "./vault";

// Write a daily task's Markdown file.
export async function writeDailyTaskFile(
  blobs: Blobs,
  vault: Vault,
  dailyTask: DailyTask,
): Promise<void> {
  await blobs.write(
    vault.dailyTaskPath(dailyTask),
    serializeDailyTask(dailyTask),
  );
}
