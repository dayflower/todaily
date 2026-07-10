import {
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComposerHandle } from "../components/Composer";
import type { DailyTaskDraft } from "../domain/commandActions";
import { type CommentOps, makeCommentOps } from "../domain/comments";
import { parseMessage, renameWithTags } from "../domain/parseMessage";
import {
  moveSubitem,
  moveTopLevel,
  sortDoneToBottom,
  sortStarredToTop,
  sortSubitemsDoneToBottom,
  sortSubitemsStarredToTop,
} from "../domain/selectors";
import { subitemDrafts } from "../domain/subitems";
import type {
  DailyTask,
  Horizon,
  LogEntry,
  NewTodoItem,
  Size,
  Status,
  TodoItem,
  View,
} from "../domain/types";
import { newString } from "../lib/hqid7";
import { animateViewTransition } from "../lib/viewTransition";
import { store } from "../store";
import type { HistoryState, SessionState } from "../store/types";

// Defaults for the store-owned `NewTodoItem` shape; callers fill title / status
// and override the rest. `horizon` defaults to `today` (the Composer's landing
// horizon); the subitem path overrides it to inherit the parent's.
function draftOf(
  over: Partial<NewTodoItem> & { title: string; status: Status },
): NewTodoItem {
  return {
    description: "",
    notes: "",
    logs: [],
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    completedAt: null,
    droppedAt: null,
    starred: false,
    urgent: false,
    important: false,
    size: null,
    due: null,
    tags: [],
    parentId: null,
    ...over,
  };
}

// Build the two factories that cover most optimistic mutators over an entity
// list: `fieldMutator` sets one scalar field to its argument; `entityMutator`
// derives the change from the current record (return null to no-op — target
// missing, or nothing actually changed). Both read the live ref (no stale
// closure) and route through the entity's optimistic `patch`. Item and dailyTask
// share this; bind it once per entity.
function makeMutatorFactories<T extends { id: string }>(
  ref: MutableRefObject<T[]>,
  patch: (id: string, change: Partial<T>) => void,
) {
  const fieldMutator =
    <K extends keyof T>(field: K) =>
    (id: string, value: T[K]) =>
      patch(id, { [field]: value } as unknown as Partial<T>);
  const entityMutator =
    <A extends unknown[]>(build: (e: T, ...args: A) => Partial<T> | null) =>
    (id: string, ...args: A) => {
      const e = ref.current.find((x) => x.id === id);
      if (!e) return;
      const change = build(e, ...args);
      if (change) patch(id, change);
    };
  return { fieldMutator, entityMutator };
}

// Tag add/remove are identical across entities with a `tags: string[]` field;
// build both from one entity's `entityMutator` (above) so item & dailyTask share
// one true implementation. After `storeState` backfills `tags`, no `?? []` is
// needed. `addTag` no-ops on a duplicate; `removeTag` drops the tag.
function makeTagMutators<T extends { id: string; tags: string[] }>(
  entityMutator: <A extends unknown[]>(
    build: (e: T, ...args: A) => Partial<T> | null,
  ) => (id: string, ...args: A) => void,
) {
  const addTag = entityMutator((e: T, tag: string) =>
    e.tags.includes(tag) ? null : ({ tags: [...e.tags, tag] } as Partial<T>),
  );
  const removeTag = entityMutator(
    (e: T, tag: string) =>
      ({ tags: e.tags.filter((t) => t !== tag) }) as Partial<T>,
  );
  return { addTag, removeTag };
}

interface Params {
  notify: (text: string, tone?: "info" | "error") => void;
  /** Current board view — `onAddTodo` lands capture-mode items on the right horizon. */
  view: View;
  /** Current selected horizon — quick-add / subitem / capture land here. */
  horizon: Horizon;
  /** App-owned inline-edit target — quick-add follows the new row into edit mode. */
  setEditingItemId: Dispatch<SetStateAction<string | null>>;
  /** App-owned board cursor — quick-add lands it on the new row. */
  setCursorId: Dispatch<SetStateAction<string | null>>;
  /** App-owned expanded set — quick-add-subitem reveals the parent. */
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  /** The single capture surface — note edits return focus to it. */
  composerRef: RefObject<ComposerHandle | null>;
  /** Global quick-capture handler, subscribed to alongside the store. */
  focusCapture: () => void;
  /** App-menu "Settings…" handler, subscribed to alongside the store. */
  openSettings: () => void;
}

export interface TodaylyData {
  // Day-scoped data state.
  items: TodoItem[];
  timeline: LogEntry[];
  dailyTasks: DailyTask[];
  dailyNotes: string;
  session: SessionState;
  loading: boolean;
  // Browser-history back / forward availability, pushed from Electron main
  // (SPEC#layout); `false` outside Electron. Drives the ‹ / › titlebar chevrons.
  canGoBack: boolean;
  canGoForward: boolean;
  // Live mirrors for stale-closure-free reads (consumed by the keyboard nav).
  itemsRef: MutableRefObject<TodoItem[]>;
  dailyTasksRef: MutableRefObject<DailyTask[]>;
  // Re-sync helpers (used by the App-owned workday / restore flows too).
  refresh: () => Promise<void>;
  refreshTimeline: () => Promise<void>;
  // Item mutators.
  changeStatus: (id: string, status: Status) => void;
  changeHorizon: (id: string, h: Horizon) => void;
  promoteItem: (id: string) => void;
  changeParent: (id: string, parentId: string | null) => void;
  changeSize: (id: string, size: Size) => void;
  changeDue: (id: string, due: string | null) => void;
  addTag: (id: string, tag: string) => void;
  removeTag: (id: string, tag: string) => void;
  changeDescription: (id: string, description: string) => void;
  changeNotes: (id: string, notes: string) => void;
  // A Comments-pane callback bundle pre-bound to one item (the six threaded-comment
  // mutations share `domain/comments.makeCommentOps`). Call per item in render.
  commentOpsForItem: (id: string) => CommentOps;
  toggleStar: (id: string) => void;
  toggleUrgent: (id: string) => void;
  toggleImportant: (id: string) => void;
  toggleDone: (id: string) => void;
  renameItem: (id: string, title: string) => void;
  deleteItem: (id: string) => void;
  moveCard: (
    id: string,
    toStatus: Status,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  moveHorizon: (
    id: string,
    toHorizon: Horizon,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  reorder: (dragId: string, targetId: string) => void;
  reorderSubitems: (dragId: string, targetId: string) => void;
  sortDoneToBottom: (visibleTopIds: string[]) => void;
  sortStarredToTop: (visibleTopIds: string[]) => void;
  sortSubitemsDoneToBottom: (parentId: string) => void;
  sortSubitemsStarredToTop: (parentId: string) => void;
  addSubitem: (parentId: string, text: string) => Promise<void>;
  quickAdd: () => Promise<void>;
  quickAddSubitem: (parentId: string) => Promise<void>;
  // Timeline mutators.
  editNote: (id: string, body: string) => void;
  removeNote: (id: string) => void;
  setNoteImportant: (id: string, important: boolean) => void;
  setNoteReplyImportant: (
    parentId: string,
    replyId: string,
    important: boolean,
  ) => void;
  addNoteReply: (parentId: string, body: string) => void;
  editNoteReply: (parentId: string, replyId: string, body: string) => void;
  removeNoteReply: (parentId: string, replyId: string) => void;
  // Daily notes.
  saveDailyNotes: (body: string) => void;
  // DailyTask mutators. `addDailyTasksList` takes plain titles (the registration
  // popover) or richer drafts with optional notes (slash commands).
  addDailyTasksList: (input: ReadonlyArray<string | DailyTaskDraft>) => void;
  changeDailyTaskNotes: (id: string, notes: string) => void;
  addDailyTaskTag: (id: string, tag: string) => void;
  removeDailyTaskTag: (id: string, tag: string) => void;
  // The Comments-pane callback bundle pre-bound to one dailyTask (mirrors
  // `commentOpsForItem`).
  commentOpsForDailyTask: (id: string) => CommentOps;
  toggleDailyTaskDone: (id: string) => void;
  toggleDailyTaskStar: (id: string) => void;
  renameDailyTask: (id: string, title: string) => void;
  deleteDailyTask: (id: string) => void;
  promoteDailyTask: (id: string) => Promise<TodoItem | null>;
  reorderDailyTasks: (dragId: string, targetId: string) => void;
  // Composer send pipeline.
  onSend: (markdown: string) => Promise<void>;
  onAddTodo: (markdown: string) => Promise<void>;
}

// The day-scoped data layer: items / timeline / dailyTasks / daily-notes / session
// state, the initial load + store-changed re-sync, and every optimistic
// (apply-locally → write → reconcile → roll-back-on-failure) mutator over them.
// App stays the only place that *wires* these — it passes in `notify`, the
// current view/horizon, and the inline-edit / cursor / expanded setters the
// quick-add path needs — but the data + writes live here. The workday / restore
// flows (which also touch the archived index + UI choreography) stay in App.
export function useTodaylyData({
  notify,
  view,
  horizon,
  setEditingItemId,
  setCursorId,
  setExpanded,
  composerRef,
  focusCapture,
  openSettings,
}: Params): TodaylyData {
  const [items, setItems] = useState<TodoItem[]>([]);
  const [timeline, setTimeline] = useState<LogEntry[]>([]);
  const [dailyTasks, setDailyTasks] = useState<DailyTask[]>([]);
  const [dailyNotes, setDailyNotes] = useState("");
  const [session, setSession] = useState<SessionState>({
    startedAt: null,
    canUndoEndOfDay: false,
    lastSessionDay: null,
  });
  const [loading, setLoading] = useState(true);
  // Browser-history back / forward availability, pushed from the Electron main
  // process on every navigation (SPEC#layout). `{ false, false }` outside Electron
  // (no main to push) — the ‹ / › chevrons render disabled there.
  const [historyNav, setHistoryNav] = useState<HistoryState>({
    canGoBack: false,
    canGoForward: false,
  });

  // A live mirror of `items` so mutators can read the current record without a
  // stale closure, and capture a precise snapshot for optimistic rollback.
  const itemsRef = useRef<TodoItem[]>(items);
  itemsRef.current = items;
  // A live mirror of `dailyTasks` so the optimistic dailyTask mutators read the
  // current record (and snapshot for rollback) without a stale closure.
  const dailyTasksRef = useRef<DailyTask[]>(dailyTasks);
  dailyTasksRef.current = dailyTasks;

  // Pull the full dataset (items + timeline) from the store into state — used
  // for the initial load and to re-sync after a main-initiated mutation (SPEC
  // SPEC#storage). The timeline is folded in here so end-of-day / restore broadcasts
  // refresh it too.
  const refresh = useCallback(
    () =>
      Promise.all([
        store.list(),
        store.timeline(),
        store.listDailyTasks(),
        store.getDailyNotes(),
        store.getSessionState(),
      ])
        .then(([loaded, tl, ms, notes, sess]) => {
          setItems(loaded);
          setTimeline(tl);
          setDailyTasks(ms);
          setDailyNotes(notes);
          setSession(sess);
        })
        .catch((err) => {
          console.error("Todaily: load failed", err);
          notify("Failed to load tasks.", "error");
        }),
    [notify],
  );

  // Refresh only the timeline (cheap, single-user) after an optimistic item
  // mutation that may surface as a curated system message (create / done /
  // archive / delete), without clobbering the optimistic `items` state.
  const refreshTimeline = useCallback(
    () =>
      store
        .timeline()
        .then(setTimeline)
        .catch((err) => console.error("Todaily: timeline load failed", err)),
    [],
  );

  // Load everything from the store on mount (SPEC#storage), and subscribe to
  // main-initiated changes (end-of-day, restore, future import) so the board
  // re-syncs when main mutates the data itself (SPEC#storage / SPEC#storage), plus the global
  // quick-capture hotkey. With the in-memory store these subscriptions are
  // no-ops; with IpcStore they listen on store-changed / focus-capture.
  useEffect(() => {
    let alive = true;
    Promise.all([
      store.list(),
      store.timeline(),
      store.listDailyTasks(),
      store.getDailyNotes(),
      store.getSessionState(),
    ]).then(
      ([loaded, tl, ms, notes, sess]) => {
        if (!alive) return;
        setItems(loaded);
        setTimeline(tl);
        setDailyTasks(ms);
        setDailyNotes(notes);
        setSession(sess);
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        console.error("Todaily: initial load failed", err);
        setLoading(false);
        notify("Failed to load tasks.", "error");
      },
    );
    const unsubscribe = store.subscribe(() => {
      void refresh();
    });
    const unsubscribeCapture = store.onFocusCapture(focusCapture);
    const unsubscribeSettings = store.onOpenSettings(openSettings);
    const unsubscribeHistory = store.onHistoryState(setHistoryNav);
    return () => {
      alive = false;
      unsubscribe();
      unsubscribeCapture();
      unsubscribeSettings();
      unsubscribeHistory();
    };
  }, [refresh, notify, focusCapture, openSettings]);

  // Persist a daily-notes edit. Optimistic like
  // `saveWiki`: the editor already holds the latest body (this onChange is
  // debounced by the editor), so set it locally and round-trip to the store,
  // surfacing a toast on failure. Day-scoped — end-of-day clears it via refresh.
  const saveDailyNotes = useCallback(
    (body: string) => {
      setDailyNotes(body);
      store.saveDailyNotes(body).catch((err) => {
        console.error("Todaily: daily notes save failed", err);
        notify("Could not save the daily notes.", "error");
      });
    },
    [notify],
  );

  // Mutators -----------------------------------------------------------------
  // Optimistic write (SPEC#storage): apply to local state immediately, send the
  // change to the store, then reconcile with the authoritative TodoItem it returns
  // (the store owns timestamps). Roll the one record back if the write fails.
  const patch = useCallback(
    (id: string, change: Partial<TodoItem>) => {
      const prevItem = itemsRef.current.find((x) => x.id === id);
      if (!prevItem) return;
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, ...change } : it)),
      );
      store
        .update(id, change)
        .then((authoritative) => {
          setItems((prev) =>
            prev.map((it) => (it.id === id ? authoritative : it)),
          );
          // A status→done or horizon→archived change surfaces as a curated
          // system message, so re-sync the timeline (SPEC#timeline / SPEC#timeline).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: update failed — rolling back", err);
          setItems((prev) => prev.map((it) => (it.id === id ? prevItem : it)));
          notify("Change failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Two factories cover the bulk of the item mutators, which are all variations
  // on the optimistic `patch` above (the special cases below — cascade, delete,
  // reposition, reorder, create — keep their own bodies):
  //   `fieldMutator` — set one scalar field to its argument.
  //   `itemMutator`  — derive the change from the current record; return null to
  //                    no-op (target missing, or nothing actually changed).
  // Both come from the shared `makeMutatorFactories` builder; stable while
  // `patch` is (`itemsRef` is a stable ref).
  const { fieldMutator, entityMutator: itemMutator } = useMemo(
    () => makeMutatorFactories(itemsRef, patch),
    [patch],
  );

  const changeStatus = useMemo(() => fieldMutator("status"), [fieldMutator]);

  const changeHorizon = useCallback(
    (id: string, h: Horizon) => {
      const item = itemsRef.current.find((x) => x.id === id);
      patch(id, { horizon: h });
      // A parent's horizon change carries along any sub-items that shared its
      // old horizon, so a project and its same-scheduled subtasks stay together
      // (SPEC#sub-todos). Subtasks deliberately placed on a different horizon stay put.
      if (item) {
        for (const child of itemsRef.current) {
          if (child.parentId === id && child.horizon === item.horizon) {
            patch(child.id, { horizon: h });
          }
        }
      }
    },
    [patch],
  );

  // Re-parent an item (SPEC#sub-todos): set its `parentId` to another top-level
  // item, or `null` to detach. The item keeps its own status/horizon — the board
  // shows a child scheduled on a different horizon than its parent with a pill
  // (selectors.boardTree), so we deliberately don't cascade the horizon here. The
  // store's `guardParent` is the final defence: it rejects nesting onto a child
  // or nesting an item that itself has children, and the optimistic `patch` rolls
  // back on rejection. The renderer only offers valid targets (parentCandidates +
  // the can-nest check) so a rejection only happens on a genuine concurrent edit.
  const changeParent = useMemo(
    () =>
      itemMutator((it, parentId: string | null) =>
        parentId === it.parentId ? null : { parentId },
      ),
    [itemMutator],
  );

  // Promote a subtask to a top-level item (SPEC#sub-todos): the detach direction
  // of `changeParent`. The store logs an `item.promoted` milestone (events.ts).
  const promoteItem = useCallback(
    (id: string) => changeParent(id, null),
    [changeParent],
  );

  const changeSize = useMemo(() => fieldMutator("size"), [fieldMutator]);

  // Free-text due date (SPEC#due): normalise blank input to `null` so an empty
  // field never renders an empty pill, then store the trimmed string verbatim.
  const changeDue = useMemo(
    () =>
      itemMutator((_item, due: string | null) => {
        const t = due?.trim() ?? "";
        return { due: t === "" ? null : t };
      }),
    [itemMutator],
  );

  const { addTag, removeTag } = useMemo(
    () => makeTagMutators(itemMutator),
    [itemMutator],
  );

  const changeDescription = useMemo(
    () => fieldMutator("description"),
    [fieldMutator],
  );

  const changeNotes = useMemo(() => fieldMutator("notes"), [fieldMutator]);

  // The Comments pane needs six threaded-comment mutators bound to one item.
  // They all read the item's current `logs[]` (comments + system milestones) and
  // hand a fresh array to `patch` (which stores it opaquely; the renderer mints
  // ids + timestamps), so `makeCommentOps` implements them once and we bind it per
  // id here. `patch` guards a missing id, so a stale/unloaded item is a no-op.
  const commentOpsForItem = useCallback(
    (id: string): CommentOps =>
      makeCommentOps({
        getLogs: () => itemsRef.current.find((x) => x.id === id)?.logs ?? [],
        apply: (logs) => patch(id, { logs }),
        newId: newString,
        now: () => new Date().toISOString(),
      }),
    [patch],
  );

  const toggleStar = useMemo(
    () => itemMutator((it) => ({ starred: !it.starred })),
    [itemMutator],
  );

  const toggleUrgent = useMemo(
    () => itemMutator((it) => ({ urgent: !it.urgent })),
    [itemMutator],
  );

  const toggleImportant = useMemo(
    () => itemMutator((it) => ({ important: !it.important })),
    [itemMutator],
  );

  const toggleDone = useMemo(
    () =>
      itemMutator((it) => ({
        status: it.status === "done" ? "inbox" : "done",
      })),
    [itemMutator],
  );

  // Rename lifts inline `#tag` tokens out of the new title into the item's tags,
  // the same way the composer's send-time parse does (parseMessage `extractTags`),
  // so a hashtag typed while renaming a task list item becomes a real tag instead
  // of dead text. With no hashtag this is a plain title set (no whitespace
  // rewrite); tags merge as a deduped union, and a title that was *only* hashtags
  // keeps its raw text so the item never loses its title.
  const renameItem = useMemo(
    () =>
      itemMutator((it, rawTitle: string) => {
        const { title, tags } = renameWithTags(rawTitle, it.tags);
        const change: Partial<TodoItem> = {};
        if (title !== it.title) change.title = title;
        if (tags.length !== it.tags.length) change.tags = tags;
        return Object.keys(change).length ? change : null;
      }),
    [itemMutator],
  );

  // Remove an item and any of its sub-todos.
  const deleteItem = useCallback(
    (id: string) => {
      const snapshot = itemsRef.current;
      setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
      // The store cascades to sub-todos; the snapshot restores all of them.
      store
        .remove(id)
        // A delete surfaces as a curated `deleted` system message (SPEC#timeline).
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: remove failed — rolling back", err);
          setItems(snapshot);
          notify("Delete failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Reposition an item next to its new neighbors, optionally changing a field
  // (status for kanban, horizon for the horizon board). One minimal move.
  const repositionItem = useCallback(
    (
      id: string,
      change: Partial<TodoItem>,
      beforeId: string | null,
      afterId: string | null,
    ) => {
      const snapshot = itemsRef.current;
      const dragged = snapshot.find((x) => x.id === id);
      if (!dragged) return;
      const moved = { ...dragged, ...change };
      // A parent's horizon move on the board carries along any sub-items that
      // shared its old horizon, so a project and its same-scheduled subtasks
      // stay together (SPEC#sub-todos). Status drags (no horizon change) leave
      // children be, as do subtasks deliberately placed on another horizon.
      const cascadeHorizon =
        change.horizon !== undefined && change.horizon !== dragged.horizon
          ? change.horizon
          : null;
      const followers =
        cascadeHorizon !== null
          ? snapshot.filter(
              (x) => x.parentId === id && x.horizon === dragged.horizon,
            )
          : [];
      const followerIds = new Set(followers.map((x) => x.id));
      const rest = snapshot
        .filter((x) => x.id !== id)
        .map((x) =>
          followerIds.has(x.id)
            ? { ...x, horizon: cascadeHorizon as Horizon }
            : x,
        );
      let at: number;
      if (beforeId) at = rest.findIndex((x) => x.id === beforeId);
      else if (afterId) {
        const ai = rest.findIndex((x) => x.id === afterId);
        at = ai >= 0 ? ai + 1 : rest.length;
      } else at = rest.length;
      if (at < 0) at = rest.length;
      rest.splice(at, 0, moved);
      setItems(rest);

      // Persist as the field change (store.update) plus the new top-level order
      // (store.reorder); reconcile the moved item, roll everything back on
      // failure. A full id-order rewrite per drop is fine for one user (SPEC#layout).
      const orderedIds = rest.filter((it) => !it.parentId).map((it) => it.id);
      const writes: Promise<unknown>[] = [store.reorder(orderedIds)];
      if (Object.keys(change).length > 0) {
        writes.push(
          store
            .update(id, change)
            .then((authoritative) =>
              setItems((prev) =>
                prev.map((it) => (it.id === id ? authoritative : it)),
              ),
            ),
        );
      }
      for (const child of followers) {
        writes.push(
          store
            .update(child.id, { horizon: cascadeHorizon as Horizon })
            .then((authoritative) =>
              setItems((prev) =>
                prev.map((it) => (it.id === child.id ? authoritative : it)),
              ),
            ),
        );
      }
      Promise.all(writes)
        // A drop into the `done` status or the `archived` horizon surfaces as a
        // curated system message (SPEC#timeline).
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: move failed — rolling back", err);
          setItems(snapshot);
          notify("Move failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Move a card to a new status, positioned next to its new neighbors.
  const moveCard = useCallback(
    (
      id: string,
      toStatus: Status,
      beforeId: string | null,
      afterId: string | null,
    ) => repositionItem(id, { status: toStatus }, beforeId, afterId),
    [repositionItem],
  );

  // Move a row to a new horizon (horizon board), positioned next to its
  // new neighbors.
  const moveHorizon = useCallback(
    (
      id: string,
      toHorizon: Horizon,
      beforeId: string | null,
      afterId: string | null,
    ) => repositionItem(id, { horizon: toHorizon }, beforeId, afterId),
    [repositionItem],
  );

  const reorder = useCallback(
    (dragId: string, targetId: string) => {
      const snapshot = itemsRef.current;
      const next = moveTopLevel(snapshot, dragId, targetId);
      setItems(next);
      const orderedIds = next.filter((it) => !it.parentId).map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: reorder failed — rolling back", err);
        setItems(snapshot);
        notify("Reorder failed — reverted.", "error");
      });
    },
    [notify],
  );

  // Reorder one parent's subitems (the detail page's subitem drag), moving
  // `dragId` to `targetId`'s slot among its siblings. Optimistic like `reorder`;
  // the full id order is persisted so `store.reorder` ranks the siblings too.
  const reorderSubitems = useCallback(
    (dragId: string, targetId: string) => {
      const snapshot = itemsRef.current;
      const next = moveSubitem(snapshot, dragId, targetId);
      if (next === snapshot) return;
      setItems(next);
      const orderedIds = next.map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: reorder subitems failed — rolling back", err);
        setItems(snapshot);
        notify("Reorder failed — reverted.", "error");
      });
    },
    [notify],
  );

  // One-shot reorder of the currently visible List rows so done items sink to
  // the bottom of the tab (a bulk manual reorder, persisted like a drag —
  // SPEC#status-and-horizon). `visibleTopIds` are the tab's top-level rows in
  // display order; off-horizon and filtered-out items keep their slot.
  const sortDoneToBottom_ = useCallback(
    (visibleTopIds: string[]) => {
      const snapshot = itemsRef.current;
      const next = sortDoneToBottom(snapshot, visibleTopIds);
      // Animate the row shuffle (rows carry a `view-transition-name`); the store
      // write below stays outside the transition.
      animateViewTransition(() => setItems(next));
      const orderedIds = next.filter((it) => !it.parentId).map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: sort-done failed — rolling back", err);
        setItems(snapshot);
        notify("Sort failed — reverted.", "error");
      });
    },
    [notify],
  );

  // One-shot reorder of the currently visible List rows so starred items rise to
  // the top of the tab (a bulk manual reorder, persisted like a drag — the mirror
  // of `sortDoneToBottom_`). `visibleTopIds` are the tab's top-level rows in
  // display order; off-horizon and filtered-out items keep their slot.
  const sortStarredToTop_ = useCallback(
    (visibleTopIds: string[]) => {
      const snapshot = itemsRef.current;
      const next = sortStarredToTop(snapshot, visibleTopIds);
      // Animate the row shuffle (rows carry a `view-transition-name`); the store
      // write below stays outside the transition.
      animateViewTransition(() => setItems(next));
      const orderedIds = next.filter((it) => !it.parentId).map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: sort-starred failed — rolling back", err);
        setItems(snapshot);
        notify("Sort failed — reverted.", "error");
      });
    },
    [notify],
  );

  // One-shot reorder of a parent's subitems so finished ones sink to the bottom
  // of the detail page's Subitems section (open → done → dropped bands). A bulk
  // manual reorder, persisted like a drag — mirrors `sortDoneToBottom_` but
  // scoped to one parent's siblings (SPEC#sub-todos).
  const sortSubitemsDoneToBottom_ = useCallback(
    (parentId: string) => {
      const snapshot = itemsRef.current;
      const next = sortSubitemsDoneToBottom(snapshot, parentId);
      if (next === snapshot) return;
      animateViewTransition(() => setItems(next));
      const orderedIds = next.map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: sort subitems failed — rolling back", err);
        setItems(snapshot);
        notify("Sort failed — reverted.", "error");
      });
    },
    [notify],
  );

  // One-shot reorder of a parent's subitems so starred ones rise to the top of
  // the detail page's Subitems section (starred → the rest bands). A bulk manual
  // reorder, persisted like a drag — mirrors `sortSubitemsDoneToBottom_`
  // (SPEC#sub-todos).
  const sortSubitemsStarredToTop_ = useCallback(
    (parentId: string) => {
      const snapshot = itemsRef.current;
      const next = sortSubitemsStarredToTop(snapshot, parentId);
      if (next === snapshot) return;
      animateViewTransition(() => setItems(next));
      const orderedIds = next.map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error(
          "Todaily: sort subitems (starred) failed — rolling back",
          err,
        );
        setItems(snapshot);
        notify("Sort failed — reverted.", "error");
      });
    },
    [notify],
  );

  // Composer send pipeline (SPEC#timeline): parse the Markdown draft into TODO
  // item(s) and/or a note, then dispatch — `store.create` per parsed item (and
  // its sub-items, fixed to the Today horizon) and `store.appendLog` for the
  // top-level note. The store mints ids / timestamps (SPEC#storage). A full refresh
  // afterward picks up the new items and the `created` system messages; the
  // consumed checkbox lines are *not* shown as note bubbles (SPEC#timeline).
  const onSend = useCallback(
    async (markdown: string) => {
      const parsed = parseMessage(markdown);
      try {
        for (const item of parsed.items) {
          const created = await store.create(
            draftOf({
              title: item.title,
              status: item.status,
              tags: item.tags,
              notes: item.notes,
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
              }),
            );
          }
        }
        if (parsed.note) await store.appendLog(parsed.note);
        await refresh();
      } catch (err) {
        console.error("Todaily: send failed", err);
        notify("Could not send.", "error");
        await refresh();
      }
    },
    [refresh, notify],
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
        for (const item of parsed.items) {
          const created = await store.create(
            draftOf({
              title: item.title,
              status: item.status,
              tags: item.tags,
              notes: item.notes,
              horizon: targetHorizon,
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
                horizon: targetHorizon,
              }),
            );
          }
        }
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
    [view, horizon, refresh, notify],
  );

  const quickAdd = useCallback(async () => {
    try {
      const item = await store.create(
        draftOf({ title: "", status: "inbox", horizon }),
      );
      await refresh();
      // Create → inline edit → the cursor follows the new row, so a follow-up
      // single-key command (x / s / …) lands on it.
      setEditingItemId(item.id);
      setCursorId(item.id);
    } catch (err) {
      console.error("Todaily: quick add failed", err);
      notify("Could not add item.", "error");
    }
  }, [horizon, refresh, notify, setEditingItemId, setCursorId]);

  // Add subitem(s) from the DetailPage (SPEC#sub-todos). The field reuses
  // `subitemDrafts` — a bare line is one inbox subitem, a `- [ ]` checklist is
  // bulk-added and flattened to one level. New subitems inherit the parent's
  // horizon (they belong to it, unlike Composer items which land on `today`).
  const addSubitem = useCallback(
    async (parentId: string, text: string) => {
      const drafts = subitemDrafts(text);
      if (drafts.length === 0) return;
      const childHorizon =
        items.find((x) => x.id === parentId)?.horizon ?? "today";
      try {
        for (const d of drafts) {
          await store.create(
            draftOf({ ...d, horizon: childHorizon, parentId }),
          );
        }
        await refresh();
      } catch (err) {
        console.error("Todaily: add subitem failed", err);
        notify("Could not add subitem.", "error");
        await refresh();
      }
    },
    [items, refresh, notify],
  );

  // Quick-add a subitem from a top-level row's overflow menu (SPEC#sub-todos):
  // mirror `quickAdd` — create one empty inbox subitem (inheriting the parent's
  // horizon), expand the parent so it shows, and start it in inline edit mode.
  const quickAddSubitem = useCallback(
    async (parentId: string) => {
      const childHorizon =
        items.find((x) => x.id === parentId)?.horizon ?? "today";
      try {
        const item = await store.create(
          draftOf({
            title: "",
            status: "inbox",
            horizon: childHorizon,
            parentId,
          }),
        );
        await refresh();
        setExpanded((prev) => new Set(prev).add(parentId));
        setEditingItemId(item.id);
        setCursorId(item.id);
      } catch (err) {
        console.error("Todaily: add subitem failed", err);
        notify("Could not add subitem.", "error");
      }
    },
    [items, refresh, notify, setExpanded, setEditingItemId, setCursorId],
  );

  // Activity-log note edits (SPEC#timeline). `editLog`/`removeLog` only touch user
  // entries in the unified log, so only the timeline needs re-syncing.
  const editNote = useCallback(
    (id: string, body: string) => {
      store
        .editLog(id, body)
        .then(() => {
          void refreshTimeline();
          // Return focus to the composer (the single capture surface) so the
          // user keeps typing where new entries land.
          composerRef.current?.focus();
        })
        .catch((err) => {
          console.error("Todaily: edit note failed", err);
          notify("Could not edit note.", "error");
        });
    },
    [refreshTimeline, notify, composerRef],
  );

  const removeNote = useCallback(
    (id: string) => {
      store
        .removeLog(id)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: delete note failed", err);
          notify("Could not delete note.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  // Toggle the "favorite" mark on a note (SPEC#timeline). Display-only; touches
  // only the user entry, so only the timeline needs re-syncing.
  const setNoteImportant = useCallback(
    (id: string, important: boolean) => {
      store
        .setLogImportant(id, important)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: mark note failed", err);
          notify("Could not update note.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  // One-level thread replies on an activity-log note (SPEC#timeline). Each touches
  // only the parent user entry's `replies`, so only the timeline needs re-syncing.
  const addNoteReply = useCallback(
    (parentId: string, body: string) => {
      store
        .appendLogReply(parentId, body)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: add reply failed", err);
          notify("Could not add reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const editNoteReply = useCallback(
    (parentId: string, replyId: string, body: string) => {
      store
        .editLogReply(parentId, replyId, body)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: edit reply failed", err);
          notify("Could not edit reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const removeNoteReply = useCallback(
    (parentId: string, replyId: string) => {
      store
        .removeLogReply(parentId, replyId)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: delete reply failed", err);
          notify("Could not delete reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const setNoteReplyImportant = useCallback(
    (parentId: string, replyId: string, important: boolean) => {
      store
        .setLogReplyImportant(parentId, replyId, important)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: mark reply failed", err);
          notify("Could not update reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  // DailyTasks (right-pane Daily tasks list) -------------------------------------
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
    [notify, refreshTimeline],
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
    [notify, refreshTimeline],
  );

  // DailyTask mutators mirror the item ones via the shared `makeMutatorFactories`
  // builder: `dailyTaskField` sets one scalar, `dailyTaskMutator` derives the change
  // from the current record (null = no-op).
  const { fieldMutator: dailyTaskField, entityMutator: dailyTaskMutator } =
    useMemo(
      () => makeMutatorFactories(dailyTasksRef, patchDailyTask),
      [patchDailyTask],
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
    [patchDailyTask],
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
    [notify, refreshTimeline],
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
    [notify],
  );

  return {
    items,
    timeline,
    dailyTasks,
    dailyNotes,
    session,
    loading,
    canGoBack: historyNav.canGoBack,
    canGoForward: historyNav.canGoForward,
    itemsRef,
    dailyTasksRef,
    refresh,
    refreshTimeline,
    changeStatus,
    changeHorizon,
    promoteItem,
    changeParent,
    changeSize,
    changeDue,
    addTag,
    removeTag,
    changeDescription,
    changeNotes,
    commentOpsForItem,
    toggleStar,
    toggleUrgent,
    toggleImportant,
    toggleDone,
    renameItem,
    deleteItem,
    moveCard,
    moveHorizon,
    reorder,
    reorderSubitems,
    sortDoneToBottom: sortDoneToBottom_,
    sortStarredToTop: sortStarredToTop_,
    sortSubitemsDoneToBottom: sortSubitemsDoneToBottom_,
    sortSubitemsStarredToTop: sortSubitemsStarredToTop_,
    addSubitem,
    quickAdd,
    quickAddSubitem,
    editNote,
    removeNote,
    setNoteImportant,
    setNoteReplyImportant,
    addNoteReply,
    editNoteReply,
    removeNoteReply,
    saveDailyNotes,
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
    onSend,
    onAddTodo,
  };
}
