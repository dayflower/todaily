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
import {
  withCommentEdited,
  withReplyAppended,
  withReplyEdited,
  withReplyRemoved,
} from "../domain/comments";
import { parseMessage } from "../domain/parseMessage";
import { moveTopLevel } from "../domain/selectors";
import { subitemDrafts } from "../domain/subitems";
import type {
  Horizon,
  LogEntry,
  MeetingItem,
  NewTaskItem,
  Size,
  Status,
  TaskItem,
  View,
} from "../domain/types";
import { newString } from "../lib/hqid7";
import { store } from "../store";
import type { SessionState } from "../store/types";

// Defaults for the store-owned `NewTaskItem` shape; callers fill title / status
// and override the rest. `horizon` defaults to `today` (the Composer's landing
// horizon); the subitem path overrides it to inherit the parent's.
function draftOf(
  over: Partial<NewTaskItem> & { title: string; status: Status },
): NewTaskItem {
  return {
    description: "",
    notes: "",
    comments: [],
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    starred: false,
    size: null,
    tags: [],
    parentId: null,
    ...over,
  };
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
}

export interface TodaylyData {
  // Day-scoped data state.
  items: TaskItem[];
  timeline: LogEntry[];
  meetings: MeetingItem[];
  dailyNotes: string;
  session: SessionState;
  loading: boolean;
  // Live mirrors for stale-closure-free reads (consumed by the keyboard nav).
  itemsRef: MutableRefObject<TaskItem[]>;
  meetingsRef: MutableRefObject<MeetingItem[]>;
  // Re-sync helpers (used by the App-owned workday / restore flows too).
  refresh: () => Promise<void>;
  refreshTimeline: () => Promise<void>;
  // Item mutators.
  patch: (id: string, change: Partial<TaskItem>) => void;
  changeStatus: (id: string, status: Status) => void;
  changeHorizon: (id: string, h: Horizon) => void;
  promoteItem: (id: string) => void;
  changeSize: (id: string, size: Size) => void;
  addTag: (id: string, tag: string) => void;
  removeTag: (id: string, tag: string) => void;
  changeDescription: (id: string, description: string) => void;
  changeNotes: (id: string, notes: string) => void;
  addComment: (id: string, body: string) => void;
  removeComment: (id: string, commentId: string) => void;
  editComment: (id: string, commentId: string, body: string) => void;
  addCommentReply: (id: string, commentId: string, body: string) => void;
  editCommentReply: (
    id: string,
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  removeCommentReply: (id: string, commentId: string, replyId: string) => void;
  toggleStar: (id: string) => void;
  toggleDone: (id: string) => void;
  renameItem: (id: string, title: string) => void;
  deleteItem: (id: string) => void;
  repositionItem: (
    id: string,
    change: Partial<TaskItem>,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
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
  addSubitem: (parentId: string, text: string) => Promise<void>;
  quickAdd: () => Promise<void>;
  quickAddSubitem: (parentId: string) => Promise<void>;
  // Timeline mutators.
  editNote: (id: string, body: string) => void;
  removeNote: (id: string) => void;
  addNoteReply: (parentId: string, body: string) => void;
  editNoteReply: (parentId: string, replyId: string, body: string) => void;
  removeNoteReply: (parentId: string, replyId: string) => void;
  // Daily notes.
  saveDailyNotes: (body: string) => void;
  // Meeting mutators.
  addMeetingsList: (titles: string[]) => void;
  patchMeeting: (id: string, change: Partial<MeetingItem>) => void;
  changeMeetingNotes: (id: string, notes: string) => void;
  addMeetingTag: (id: string, tag: string) => void;
  removeMeetingTag: (id: string, tag: string) => void;
  addMeetingComment: (id: string, body: string) => void;
  removeMeetingComment: (id: string, commentId: string) => void;
  editMeetingComment: (id: string, commentId: string, body: string) => void;
  addMeetingCommentReply: (id: string, commentId: string, body: string) => void;
  editMeetingCommentReply: (
    id: string,
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  removeMeetingCommentReply: (
    id: string,
    commentId: string,
    replyId: string,
  ) => void;
  toggleMeetingDone: (id: string) => void;
  renameMeeting: (id: string, title: string) => void;
  deleteMeeting: (id: string) => void;
  // Composer send pipeline.
  onSend: (markdown: string) => Promise<void>;
  onAddTodo: (markdown: string) => Promise<void>;
}

// The day-scoped data layer: items / timeline / meetings / daily-notes / session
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
}: Params): TodaylyData {
  const [items, setItems] = useState<TaskItem[]>([]);
  const [timeline, setTimeline] = useState<LogEntry[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [dailyNotes, setDailyNotes] = useState("");
  const [session, setSession] = useState<SessionState>({
    startedAt: null,
    canUndoEndOfDay: false,
    lastSessionDay: null,
  });
  const [loading, setLoading] = useState(true);

  // A live mirror of `items` so mutators can read the current record without a
  // stale closure, and capture a precise snapshot for optimistic rollback.
  const itemsRef = useRef<TaskItem[]>(items);
  itemsRef.current = items;
  // A live mirror of `meetings` so the optimistic meeting mutators read the
  // current record (and snapshot for rollback) without a stale closure.
  const meetingsRef = useRef<MeetingItem[]>(meetings);
  meetingsRef.current = meetings;

  // Pull the full dataset (items + timeline) from the store into state — used
  // for the initial load and to re-sync after a main-initiated mutation (SPEC
  // §4.4). The timeline is folded in here so end-of-day / restore broadcasts
  // refresh it too.
  const refresh = useCallback(
    () =>
      Promise.all([
        store.list(),
        store.timeline(),
        store.listMeetings(),
        store.getDailyNotes(),
        store.getSessionState(),
      ])
        .then(([loaded, tl, ms, notes, sess]) => {
          setItems(loaded);
          setTimeline(tl);
          setMeetings(ms);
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

  // Load everything from the store on mount (SPEC §4.4), and subscribe to
  // main-initiated changes (end-of-day, restore, future import) so the board
  // re-syncs when main mutates the data itself (SPEC §4.4 / §6.3), plus the global
  // quick-capture hotkey. With the in-memory store these subscriptions are
  // no-ops; with IpcStore they listen on store-changed / focus-capture.
  useEffect(() => {
    let alive = true;
    Promise.all([
      store.list(),
      store.timeline(),
      store.listMeetings(),
      store.getDailyNotes(),
      store.getSessionState(),
    ]).then(
      ([loaded, tl, ms, notes, sess]) => {
        if (!alive) return;
        setItems(loaded);
        setTimeline(tl);
        setMeetings(ms);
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
    return () => {
      alive = false;
      unsubscribe();
      unsubscribeCapture();
    };
  }, [refresh, notify, focusCapture]);

  // Persist a daily-notes edit (PLAN-DAILY-NOTES Phase 4). Optimistic like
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
  // Optimistic write (SPEC §4.4): apply to local state immediately, send the
  // change to the store, then reconcile with the authoritative TaskItem it returns
  // (the store owns timestamps). Roll the one record back if the write fails.
  const patch = useCallback(
    (id: string, change: Partial<TaskItem>) => {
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
          // system message, so re-sync the timeline (SPEC §3.5 / §5.10).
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
  const fieldMutator = useCallback(
    <K extends keyof TaskItem>(field: K) =>
      (id: string, value: TaskItem[K]) =>
        patch(id, { [field]: value } as Partial<TaskItem>),
    [patch],
  );
  const itemMutator = useCallback(
    <A extends unknown[]>(
      build: (item: TaskItem, ...args: A) => Partial<TaskItem> | null,
    ) =>
      (id: string, ...args: A) => {
        const it = itemsRef.current.find((x) => x.id === id);
        if (!it) return;
        const change = build(it, ...args);
        if (change) patch(id, change);
      },
    [patch],
  );

  const changeStatus = useMemo(() => fieldMutator("status"), [fieldMutator]);

  const changeHorizon = useCallback(
    (id: string, h: Horizon) => {
      const item = itemsRef.current.find((x) => x.id === id);
      patch(id, { horizon: h });
      // A parent's horizon change carries along any sub-items that shared its
      // old horizon, so a project and its same-scheduled subtasks stay together
      // (SPEC §3.4). Subtasks deliberately placed on a different horizon stay put.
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

  // Promote a subtask to a top-level item (SPEC §3.4): clear its `parentId`.
  // status/horizon are already independent of the parent, so detaching is all
  // it takes; the store logs an `item.promoted` milestone (events.ts).
  const promoteItem = useMemo(
    () => itemMutator(() => ({ parentId: null })),
    [itemMutator],
  );

  const changeSize = useMemo(() => fieldMutator("size"), [fieldMutator]);

  const addTag = useMemo(
    () =>
      itemMutator((it, tag: string) =>
        it.tags.includes(tag) ? null : { tags: [...it.tags, tag] },
      ),
    [itemMutator],
  );

  const removeTag = useMemo(
    () =>
      itemMutator((it, tag: string) => ({
        tags: it.tags.filter((t) => t !== tag),
      })),
    [itemMutator],
  );

  const changeDescription = useMemo(
    () => fieldMutator("description"),
    [fieldMutator],
  );

  const changeNotes = useMemo(() => fieldMutator("notes"), [fieldMutator]);

  const addComment = useMemo(
    () =>
      itemMutator((it, body: string) => ({
        // Comments are embedded objects the store treats opaquely (its diff only
        // tracks scalar item fields), so the renderer mints their id + timestamp.
        comments: [
          ...it.comments,
          { id: newString(), body, createdAt: new Date().toISOString() },
        ],
      })),
    [itemMutator],
  );

  const removeComment = useMemo(
    () =>
      itemMutator((it, commentId: string) => ({
        comments: it.comments.filter((c) => c.id !== commentId),
      })),
    [itemMutator],
  );

  const editComment = useMemo(
    () =>
      itemMutator((it, commentId: string, body: string) => ({
        comments: withCommentEdited(
          it.comments,
          commentId,
          body,
          new Date().toISOString(),
        ),
      })),
    [itemMutator],
  );

  const addCommentReply = useMemo(
    () =>
      itemMutator((it, commentId: string, body: string) => ({
        // The renderer mints the reply id + timestamp (the store stores the
        // comments array opaquely), matching addComment.
        comments: withReplyAppended(it.comments, commentId, {
          id: newString(),
          body,
          createdAt: new Date().toISOString(),
        }),
      })),
    [itemMutator],
  );

  const editCommentReply = useMemo(
    () =>
      itemMutator((it, commentId: string, replyId: string, body: string) => ({
        comments: withReplyEdited(
          it.comments,
          commentId,
          replyId,
          body,
          new Date().toISOString(),
        ),
      })),
    [itemMutator],
  );

  const removeCommentReply = useMemo(
    () =>
      itemMutator((it, commentId: string, replyId: string) => ({
        comments: withReplyRemoved(it.comments, commentId, replyId),
      })),
    [itemMutator],
  );

  const toggleStar = useMemo(
    () => itemMutator((it) => ({ starred: !it.starred })),
    [itemMutator],
  );

  const toggleDone = useMemo(
    () =>
      itemMutator((it) => ({
        status: it.status === "done" ? "inbox" : "done",
      })),
    [itemMutator],
  );

  const renameItem = useMemo(() => fieldMutator("title"), [fieldMutator]);

  // Remove an item and any of its sub-todos.
  const deleteItem = useCallback(
    (id: string) => {
      const snapshot = itemsRef.current;
      setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
      // The store cascades to sub-todos; the snapshot restores all of them.
      store
        .remove(id)
        // A delete surfaces as a curated `deleted` system message (§3.5).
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
      change: Partial<TaskItem>,
      beforeId: string | null,
      afterId: string | null,
    ) => {
      const snapshot = itemsRef.current;
      const dragged = snapshot.find((x) => x.id === id);
      if (!dragged) return;
      const moved = { ...dragged, ...change };
      // A parent's horizon move on the board carries along any sub-items that
      // shared its old horizon, so a project and its same-scheduled subtasks
      // stay together (SPEC §3.4). Status drags (no horizon change) leave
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
      // failure. A full id-order rewrite per drop is fine for one user (§5.3).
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
        // curated system message (§3.5).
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

  // Composer send pipeline (SPEC §5.10): parse the Markdown draft into TODO
  // item(s) and/or a note, then dispatch — `store.create` per parsed item (and
  // its sub-items, fixed to the Today horizon) and `store.appendLog` for the
  // top-level note. The store mints ids / timestamps (SPEC §4.1). A full refresh
  // afterward picks up the new items and the `created` system messages; the
  // consumed checkbox lines are *not* shown as note bubbles (§5.10).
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
      // single-key command (x / s / …) lands on it (PLAN-KEYBOARD §5.6).
      setEditingItemId(item.id);
      setCursorId(item.id);
    } catch (err) {
      console.error("Todaily: quick add failed", err);
      notify("Could not add item.", "error");
    }
  }, [horizon, refresh, notify, setEditingItemId, setCursorId]);

  // Add subitem(s) from the DetailPage (SPEC §3.4). The field reuses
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

  // Quick-add a subitem from a top-level row's overflow menu (SPEC §3.4):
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

  // Activity-log note edits (SPEC §5.10). `editLog`/`removeLog` only touch user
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

  // One-level thread replies on an activity-log note (SPEC §3.7). Each touches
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

  // Meetings (right-pane Meetings list) -------------------------------------
  // Append new meetings from the popover draft. Not optimistic — the store mints
  // ids — so reconcile with the authoritative list it returns.
  const addMeetingsList = useCallback(
    (titles: string[]) => {
      if (titles.length === 0) return;
      store
        .addMeetings(titles)
        .then(setMeetings)
        .catch((err) => {
          console.error("Todaily: add meetings failed", err);
          notify("Could not add meetings.", "error");
        });
    },
    [notify],
  );

  // Optimistic meeting field write (mirrors `patch` for items): apply locally,
  // send to the store, reconcile with the authoritative MeetingItem, roll back on
  // failure.
  const patchMeeting = useCallback(
    (id: string, change: Partial<MeetingItem>) => {
      const prev = meetingsRef.current.find((m) => m.id === id);
      if (!prev) return;
      setMeetings((ms) =>
        ms.map((m) => (m.id === id ? { ...m, ...change } : m)),
      );
      store
        .updateMeeting(id, change)
        .then((authoritative) => {
          setMeetings((ms) => ms.map((m) => (m.id === id ? authoritative : m)));
          // A done-toggle surfaces as a "Completed meeting" system message, so
          // re-sync the timeline (cheap; mirrors item `patch`).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: meeting update failed — rolling back", err);
          setMeetings((ms) => ms.map((m) => (m.id === id ? prev : m)));
          notify("Change failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Meeting mutators mirror the item ones: `meetingField` sets one scalar,
  // `meetingMutator` derives the change from the current record (null = no-op).
  const meetingField = useCallback(
    <K extends keyof MeetingItem>(field: K) =>
      (id: string, value: MeetingItem[K]) =>
        patchMeeting(id, { [field]: value } as Partial<MeetingItem>),
    [patchMeeting],
  );
  const meetingMutator = useCallback(
    <A extends unknown[]>(
      build: (m: MeetingItem, ...args: A) => Partial<MeetingItem> | null,
    ) =>
      (id: string, ...args: A) => {
        const m = meetingsRef.current.find((x) => x.id === id);
        if (!m) return;
        const change = build(m, ...args);
        if (change) patchMeeting(id, change);
      },
    [patchMeeting],
  );

  const changeMeetingNotes = useMemo(
    () => meetingField("notes"),
    [meetingField],
  );

  const addMeetingTag = useMemo(
    () =>
      meetingMutator((m, tag: string) => {
        const tags = m.tags ?? [];
        return tags.includes(tag) ? null : { tags: [...tags, tag] };
      }),
    [meetingMutator],
  );

  const removeMeetingTag = useMemo(
    () =>
      meetingMutator((m, tag: string) => ({
        tags: (m.tags ?? []).filter((t) => t !== tag),
      })),
    [meetingMutator],
  );

  const addMeetingComment = useMemo(
    () =>
      meetingMutator((m, body: string) => ({
        // Comments are embedded objects (the store mints item ids; meetings reuse
        // the shape), so the renderer mints their id + timestamp like item comments.
        comments: [
          ...m.comments,
          { id: newString(), body, createdAt: new Date().toISOString() },
        ],
      })),
    [meetingMutator],
  );

  const removeMeetingComment = useMemo(
    () =>
      meetingMutator((m, commentId: string) => ({
        comments: m.comments.filter((c) => c.id !== commentId),
      })),
    [meetingMutator],
  );

  const editMeetingComment = useMemo(
    () =>
      meetingMutator((m, commentId: string, body: string) => ({
        comments: withCommentEdited(
          m.comments,
          commentId,
          body,
          new Date().toISOString(),
        ),
      })),
    [meetingMutator],
  );

  const addMeetingCommentReply = useMemo(
    () =>
      meetingMutator((m, commentId: string, body: string) => ({
        comments: withReplyAppended(m.comments, commentId, {
          id: newString(),
          body,
          createdAt: new Date().toISOString(),
        }),
      })),
    [meetingMutator],
  );

  const editMeetingCommentReply = useMemo(
    () =>
      meetingMutator((m, commentId: string, replyId: string, body: string) => ({
        comments: withReplyEdited(
          m.comments,
          commentId,
          replyId,
          body,
          new Date().toISOString(),
        ),
      })),
    [meetingMutator],
  );

  const removeMeetingCommentReply = useMemo(
    () =>
      meetingMutator((m, commentId: string, replyId: string) => ({
        comments: withReplyRemoved(m.comments, commentId, replyId),
      })),
    [meetingMutator],
  );

  const toggleMeetingDone = useMemo(
    () => meetingMutator((m) => ({ done: !m.done })),
    [meetingMutator],
  );

  const renameMeeting = useMemo(() => meetingField("title"), [meetingField]);

  // Delete a meeting (optimistic, like `deleteItem`): drop it locally, remove it
  // through the store, roll back on failure. If we were viewing its notes page,
  // leave it.
  const deleteMeeting = useCallback(
    (id: string) => {
      const snapshot = meetingsRef.current;
      setMeetings((ms) => ms.filter((m) => m.id !== id));
      store.removeMeeting(id).catch((err) => {
        console.error("Todaily: remove meeting failed — rolling back", err);
        setMeetings(snapshot);
        notify("Delete failed — reverted.", "error");
      });
    },
    [notify],
  );

  return {
    items,
    timeline,
    meetings,
    dailyNotes,
    session,
    loading,
    itemsRef,
    meetingsRef,
    refresh,
    refreshTimeline,
    patch,
    changeStatus,
    changeHorizon,
    promoteItem,
    changeSize,
    addTag,
    removeTag,
    changeDescription,
    changeNotes,
    addComment,
    removeComment,
    editComment,
    addCommentReply,
    editCommentReply,
    removeCommentReply,
    toggleStar,
    toggleDone,
    renameItem,
    deleteItem,
    repositionItem,
    moveCard,
    moveHorizon,
    reorder,
    addSubitem,
    quickAdd,
    quickAddSubitem,
    editNote,
    removeNote,
    addNoteReply,
    editNoteReply,
    removeNoteReply,
    saveDailyNotes,
    addMeetingsList,
    patchMeeting,
    changeMeetingNotes,
    addMeetingTag,
    removeMeetingTag,
    addMeetingComment,
    removeMeetingComment,
    editMeetingComment,
    addMeetingCommentReply,
    editMeetingCommentReply,
    removeMeetingCommentReply,
    toggleMeetingDone,
    renameMeeting,
    deleteMeeting,
    onSend,
    onAddTodo,
  };
}
