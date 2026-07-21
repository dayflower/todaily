import { useCallback } from "react";
import {
  type CommandAction,
  type DailyTaskDraft,
  validateActions,
} from "../domain/commandActions";
import { store } from "../store";
import type { SlashCommand } from "../store/types";

interface Params {
  /** Re-sync the day-scoped timeline after a command writes a system message. */
  refreshTimeline: () => Promise<void> | void;
  /** Register dailyTask drafts from a `create-daily-task` action (useTodaylyData). */
  addDailyTasksList: (input: ReadonlyArray<string | DailyTaskDraft>) => void;
  /** Reveal the Daily tasks pane so a `create-daily-task` result shows. */
  setDailyTasksVisible: (visible: boolean) => void;
  notify: (text: string, tone?: "info" | "error") => void;
}

export interface CommandOps {
  /** Run a palette command and resolve `true` when the palette should close. */
  runPaletteCommand: (cmd: SlashCommand, args: string[]) => Promise<boolean>;
}

// The slash-command runner (SPEC#commands), lifted out of App so the renderer's
// "App owns mutations and talks only to the store" rule holds (mirrors
// useWikiPage). Internally it dispatches validated command actions through the
// store and records each run as a `command.run` system-log line; only the
// palette-facing `runPaletteCommand` is exposed.
export function useCommands({
  refreshTimeline,
  addDailyTasksList,
  setDailyTasksVisible,
  notify,
}: Params): CommandOps {
  // Apply one validated command action through the existing mutators, so App
  // stays the sole mutation owner that talks only to `store` (SPEC#commands).
  const dispatchCommandAction = useCallback(
    (action: CommandAction) => {
      if (action.action === "append-log") {
        // A literal note to the Timeline (not the composer's task-parsing path).
        store
          .appendLog(action.body)
          .then(() => refreshTimeline())
          .catch((err) => {
            console.error("Todaily: command append-log failed", err);
            notify("Could not append the log entry.", "error");
          });
      } else if (action.action === "create-daily-task") {
        // Reuse the DailyTasks add (titles + optional per-item notes); reveal the
        // pane so the result shows.
        setDailyTasksVisible(true);
        addDailyTasksList(action.items);
      }
    },
    [refreshTimeline, notify, addDailyTasksList, setDailyTasksVisible],
  );

  // Record a command's outcome as a `command.run` system-log line (SPEC#commands)
  // and refresh the timeline so it shows. Best-effort — a logging failure must
  // not mask the command's own result.
  const recordCommandRun = useCallback(
    (message: string) => {
      store
        .logCommandRun(message)
        .then(() => refreshTimeline())
        .catch((err) => console.error("Todaily: log command run failed", err));
    },
    [refreshTimeline],
  );

  // Run a palette command (SPEC#commands): execute it via the store, validate the
  // JSON it printed into actions, dispatch them, write a system-log line for the
  // run (success/failure + any stderr), and toast a short status. Resolves `true`
  // when the palette should close. This owns the run (not the palette) to keep all
  // mutation here. Takes the whole `SlashCommand`: the run resolves by the
  // path-derived `cmd.id` (unique per file), while the toast / log lines show
  // the display `cmd.name`.
  const runPaletteCommand = useCallback(
    async (cmd: SlashCommand, args: string[]): Promise<boolean> => {
      let result: Awaited<ReturnType<typeof store.runCommand>>;
      try {
        result = await store.runCommand(cmd.id, args);
      } catch (err) {
        console.error("Todaily: run command failed", err);
        notify("Could not run the command.", "error");
        recordCommandRun(`Command “${cmd.name}” could not be run.`);
        return false;
      }
      // A failed run (non-zero exit, timeout, bad JSON): log the reason + stderr.
      if (!result.ok) {
        notify(result.error, "error");
        const lines = [`Command “${cmd.name}” failed: ${result.error}`];
        if (result.stderr) lines.push(result.stderr);
        recordCommandRun(lines.join("\n"));
        return false;
      }
      // A successful run: dispatch the valid actions, note any rejected ones.
      const { valid, errors } = validateActions(result.output);
      for (const action of valid) dispatchCommandAction(action);
      const summary =
        valid.length > 0
          ? `applied ${valid.length} action${valid.length > 1 ? "s" : ""}`
          : "no actions";
      const lines = [`Ran command “${cmd.name}” — ${summary}.`];
      if (errors.length > 0) lines.push(...errors);
      if (result.stderr) lines.push(result.stderr);
      recordCommandRun(lines.join("\n"));
      if (errors.length > 0) notify(errors.join(" "), "error");
      else notify(`Ran “${cmd.name}” — ${summary}.`);
      // Close unless the command produced only errors and applied nothing.
      return errors.length === 0 || valid.length > 0;
    },
    [notify, dispatchCommandAction, recordCommandRun],
  );

  return { runPaletteCommand };
}
