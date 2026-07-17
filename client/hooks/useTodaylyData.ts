import {
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
  useCallback,
  useRef,
  useState,
} from "react";
import type { ComposerHandle } from "../components/Composer";
import type { DailyTaskDraft } from "../domain/commandActions";
import type { CommentOps } from "../domain/comments";
import type {
  DailyTask,
  Horizon,
  LogEntry,
  Size,
  Status,
  TodoItem,
  View,
} from "../domain/types";
import { store } from "../store";
import type { SessionState } from "../store/types";
import { useComposerSend } from "./useComposerSend";
import { useDailyTaskData } from "./useDailyTaskData";
import { useItemMutators } from "./useItemMutators";
import { useStoreEvents } from "./useStoreEvents";
import { useTimelineNotes } from "./useTimelineNotes";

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
  changeSize: (id: string, size: Size | null) => void;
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
//
// This hook is a composing facade: it owns the state + refresh plumbing and
// delegates the mutator families to `useItemMutators` / `useTimelineNotes` /
// `useDailyTaskData` / `useComposerSend`, with `useStoreEvents` handling the
// initial load + store subscriptions. The returned shape is unchanged.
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

  const { loading, canGoBack, canGoForward } = useStoreEvents({
    refresh,
    focusCapture,
    openSettings,
  });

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

  const itemMutators = useItemMutators({
    items,
    itemsRef,
    setItems,
    notify,
    horizon,
    refresh,
    refreshTimeline,
    setEditingItemId,
    setCursorId,
    setExpanded,
  });

  const timelineNotes = useTimelineNotes({
    notify,
    refreshTimeline,
    composerRef,
  });

  const dailyTaskData = useDailyTaskData({
    dailyTasksRef,
    setDailyTasks,
    notify,
    refresh,
    refreshTimeline,
  });

  const composerSend = useComposerSend({ notify, view, horizon, refresh });

  return {
    items,
    timeline,
    dailyTasks,
    dailyNotes,
    session,
    loading,
    canGoBack,
    canGoForward,
    itemsRef,
    dailyTasksRef,
    refresh,
    refreshTimeline,
    ...itemMutators,
    ...timelineNotes,
    saveDailyNotes,
    ...dailyTaskData,
    ...composerSend,
  };
}
