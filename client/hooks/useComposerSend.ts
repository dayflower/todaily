import { useCallback } from "react";
import { type ParsedItem, parseMessage } from "../domain/parseMessage";
import type { Horizon, NewTodoItem, View } from "../domain/types";
import { store } from "../store";
import { draftOf } from "./mutatorHelpers";

interface Params {
  notify: (text: string, tone?: "info" | "error") => void;
  /** Current board view — `onAddTodo` lands capture-mode items on the right horizon. */
  view: View;
  /** Current selected horizon — capture-mode items land here. */
  horizon: Horizon;
  refresh: () => Promise<void>;
}

// Composer send pipeline (SPEC#timeline): parse the Markdown draft into TODO
// item(s) and/or a note, then dispatch — `store.create` per parsed item (and
// its sub-items, fixed to the Today horizon) and `store.appendLog` for the
// top-level note. The store mints ids / timestamps (SPEC#storage). A full refresh
// afterward picks up the new items and the `created` system messages; the
// consumed checkbox lines are *not* shown as note bubbles (SPEC#timeline).
export function useComposerSend({ notify, view, horizon, refresh }: Params) {
  // Create the parsed Composer item(s) — and their sub-items — through the
  // store, the shared trunk of `onSend` / `onAddTodo`. `extra` merges into
  // every draft (capture mode pins the target horizon).
  const createParsedItems = useCallback(
    async (parsedItems: ParsedItem[], extra: Partial<NewTodoItem> = {}) => {
      for (const item of parsedItems) {
        const created = await store.create(
          draftOf({
            title: item.title,
            status: item.status,
            tags: item.tags,
            notes: item.notes,
            ...extra,
          }),
        );
        for (const child of item.children) {
          await store.create(
            draftOf({
              title: child.title,
              status: child.status,
              tags: child.tags,
              description: child.description,
              parentId: created.id,
              ...extra,
            }),
          );
        }
      }
    },
    [],
  );

  const onSend = useCallback(
    async (markdown: string) => {
      const parsed = parseMessage(markdown);
      try {
        await createParsedItems(parsed.items);
        if (parsed.note) await store.appendLog(parsed.note);
        await refresh();
      } catch (err) {
        console.error("Todaily: send failed", err);
        notify("Could not send.", "error");
        await refresh();
      }
    },
    [createParsedItems, refresh, notify],
  );

  // Composer TODO-capture mode: each send creates TODO item(s) instead of
  // logging a note (the bottom-left toggle in the Todo-board composer). Runs the
  // same `parseMessage` as `onSend` so `[ongoing]` / `- [ ]` still work, but the
  // top-level prose that `onSend` would log becomes a plain inbox item — nothing
  // here is a note. New items land on the current horizon, or Today on the
  // all-horizons board (which has no single selected horizon).
  const onAddTodo = useCallback(
    async (markdown: string) => {
      const targetHorizon: Horizon = view === "horizon" ? "today" : horizon;
      // Capture mode treats a bare "[doing] foo" as a task (no `- [ ]` needed).
      const parsed = parseMessage(markdown, { bareBracketTasks: true });
      try {
        await createParsedItems(parsed.items, { horizon: targetHorizon });
        if (parsed.note) {
          await store.create(
            draftOf({
              title: parsed.note,
              status: "inbox",
              horizon: targetHorizon,
            }),
          );
        }
        await refresh();
      } catch (err) {
        console.error("Todaily: add todo failed", err);
        notify("Could not add task.", "error");
        await refresh();
      }
    },
    [view, horizon, createParsedItems, refresh, notify],
  );

  return { onSend, onAddTodo };
}
