import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useMemo,
} from "react";
import type { DailyTaskDraft } from "../domain/commandActions";
import { type CommentOps, makeCommentOps } from "../domain/comments";
import type { DailyTask, TodoItem } from "../domain/types";
import { newString } from "../lib/hqid7";
import { store } from "../store";
import { makeMutatorFactories, makeTagMutators } from "./mutatorHelpers";

interface Params {
  /** Facade-owned dailyTasks live mirror + setter (mutators read/write both). */
  dailyTasksRef: MutableRefObject<DailyTask[]>;
  setDailyTasks: Dispatch<SetStateAction<DailyTask[]>>;
  notify: (text: string, tone?: "info" | "error") => void;
  refresh: () => Promise<void>;
  refreshTimeline: () => Promise<void>;
}

// The DailyTask (right-pane Daily tasks list) mutators — the dailyTask mirror of
// `useItemMutators`, built on the same optimistic patch + shared factories.
// State stays facade-owned (useTodaylyData) — this hook only gets the setter.
export function useDailyTaskData({
  dailyTasksRef,
  setDailyTasks,
  notify,
  refresh,
  refreshTimeline,
}: Params) {
  // Append new daily tasks. Accepts plain titles (the registration popover) or
  // drafts carrying optional notes / starred (slash commands). Not optimistic —
  // the store mints ids — so reconcile with the authoritative list it returns;
  // any drafts with extra fields get a follow-up `updateDailyTask` against the
  // newly-created rows (the store appends them in order, so they're the tail of
  // the returned list).
  const addDailyTasksList = useCallback(
    (input: ReadonlyArray<string | DailyTaskDraft>) => {
      const drafts: DailyTaskDraft[] = input.map((x) =>
        typeof x === "string" ? { title: x } : x,
      );
      const titles = drafts.map((d) => d.title);
      if (titles.length === 0) return;
      store
        .addDailyTasks(titles)
        .then((list) => {
          setDailyTasks(list);
          // Each new task emits a "Created daily task" system message, so
          // re-sync the timeline (mirrors `patchDailyTask`).
          void refreshTimeline();
          const added = list.slice(list.length - drafts.length);
          const patches = drafts
            .map((d, i) => {
              const patch: Partial<DailyTask> = {};
              if (d.notes && d.notes.trim() !== "") patch.notes = d.notes;
              // Only flip to starred (rows are created un-starred).
              if (d.starred) patch.starred = true;
              // Rows are created with no tags; attach any the draft carries.
              if (d.tags && d.tags.length > 0) patch.tags = d.tags;
              return { id: added[i]?.id, patch };
            })
            .filter(
              (u): u is { id: string; patch: Partial<DailyTask> } =>
                !!u.id && Object.keys(u.patch).length > 0,
            );
          if (patches.length === 0) return;
          return Promise.all(
            patches.map((u) => store.updateDailyTask(u.id, u.patch)),
          ).then((updated) => {
            setDailyTasks((ms) =>
              ms.map((m) => updated.find((u) => u.id === m.id) ?? m),
            );
          });
        })
        .catch((err) => {
          console.error("Todaily: add dailyTasks failed", err);
          notify("Could not add dailyTasks.", "error");
        });
    },
    [setDailyTasks, notify, refreshTimeline],
  );

  // Optimistic dailyTask field write (mirrors `patch` for items): apply locally,
  // send to the store, reconcile with the authoritative DailyTask, roll back on
  // failure.
  const patchDailyTask = useCallback(
    (id: string, change: Partial<DailyTask>) => {
      const prev = dailyTasksRef.current.find((m) => m.id === id);
      if (!prev) return;
      setDailyTasks((ms) =>
        ms.map((m) => (m.id === id ? { ...m, ...change } : m)),
      );
      store
        .updateDailyTask(id, change)
        .then((authoritative) => {
          setDailyTasks((ms) =>
            ms.map((m) => (m.id === id ? authoritative : m)),
          );
          // A done-toggle surfaces as a "Completed dailyTask" system message, so
          // re-sync the timeline (cheap; mirrors item `patch`).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: dailyTask update failed — rolling back", err);
          setDailyTasks((ms) => ms.map((m) => (m.id === id ? prev : m)));
          notify("Change failed — reverted.", "error");
        });
    },
    [dailyTasksRef, setDailyTasks, notify, refreshTimeline],
  );

  // DailyTask mutators mirror the item ones via the shared `makeMutatorFactories`
  // builder: `dailyTaskField` sets one scalar, `dailyTaskMutator` derives the change
  // from the current record (null = no-op).
  const { fieldMutator: dailyTaskField, entityMutator: dailyTaskMutator } =
    useMemo(
      () => makeMutatorFactories(dailyTasksRef, patchDailyTask),
      [dailyTasksRef, patchDailyTask],
    );

  const changeDailyTaskNotes = useMemo(
    () => dailyTaskField("notes"),
    [dailyTaskField],
  );

  const { addTag: addDailyTaskTag, removeTag: removeDailyTaskTag } = useMemo(
    () => makeTagMutators(dailyTaskMutator),
    [dailyTaskMutator],
  );

  // The dailyTask Comments pane's six mutators, bound per id (mirrors
  // `commentOpsForItem`; `patchDailyTask` guards a missing id).
  const commentOpsForDailyTask = useCallback(
    (id: string): CommentOps =>
      makeCommentOps({
        getLogs: () =>
          dailyTasksRef.current.find((m) => m.id === id)?.logs ?? [],
        apply: (logs) => patchDailyTask(id, { logs }),
        newId: newString,
        now: () => new Date().toISOString(),
      }),
    [dailyTasksRef, patchDailyTask],
  );

  const toggleDailyTaskDone = useMemo(
    () => dailyTaskMutator((m) => ({ done: !m.done })),
    [dailyTaskMutator],
  );

  const toggleDailyTaskStar = useMemo(
    () => dailyTaskMutator((m) => ({ starred: !m.starred })),
    [dailyTaskMutator],
  );

  const renameDailyTask = useMemo(
    () => dailyTaskField("title"),
    [dailyTaskField],
  );

  // Delete a daily task (optimistic, like `deleteItem`): drop it locally, remove it
  // through the store, roll back on failure. If we were viewing its notes page,
  // leave it.
  const deleteDailyTask = useCallback(
    (id: string) => {
      const snapshot = dailyTasksRef.current;
      setDailyTasks((ms) => ms.filter((m) => m.id !== id));
      store
        .removeDailyTask(id)
        .then(() => {
          // The removal emits a "Deleted daily task" system message, so re-sync
          // the timeline (mirrors `patchDailyTask`).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: remove dailyTask failed — rolling back", err);
          setDailyTasks(snapshot);
          notify("Delete failed — reverted.", "error");
        });
    },
    [dailyTasksRef, setDailyTasks, notify, refreshTimeline],
  );

  // Promote a daily task into a Todo item (SPEC#daily-tasks). A multi-entity
  // mutation (create item + remove daily task + a milestone), so — like `onSend` —
  // it awaits the store then does a full `refresh()` rather than juggling
  // optimistic state. Returns the new item (or null on failure) so the caller can
  // open it.
  const promoteDailyTask = useCallback(
    async (id: string): Promise<TodoItem | null> => {
      try {
        const item = await store.promoteDailyTask(id);
        await refresh();
        return item;
      } catch (err) {
        console.error("Todaily: promote dailyTask failed", err);
        notify("Could not promote to Todo.", "error");
        await refresh();
        return null;
      }
    },
    [refresh, notify],
  );

  // Reorder dailyTasks by moving `dragId` to `targetId`'s slot (optimistic, like
  // `reorder` for tasks). DailyTasks are flat, so this is a plain array splice.
  const reorderDailyTasks = useCallback(
    (dragId: string, targetId: string) => {
      const snapshot = dailyTasksRef.current;
      const from = snapshot.findIndex((m) => m.id === dragId);
      const to = snapshot.findIndex((m) => m.id === targetId);
      if (from < 0 || to < 0 || from === to) return;
      const next = [...snapshot];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      setDailyTasks(next);
      const orderedIds = next.map((m) => m.id);
      store.reorderDailyTasks(orderedIds).catch((err) => {
        console.error("Todaily: reorder dailyTasks failed — rolling back", err);
        setDailyTasks(snapshot);
        notify("Reorder failed — reverted.", "error");
      });
    },
    [dailyTasksRef, setDailyTasks, notify],
  );

  return {
    addDailyTasksList,
    changeDailyTaskNotes,
    addDailyTaskTag,
    removeDailyTaskTag,
    commentOpsForDailyTask,
    toggleDailyTaskDone,
    toggleDailyTaskStar,
    renameDailyTask,
    deleteDailyTask,
    promoteDailyTask,
    reorderDailyTasks,
  };
}
