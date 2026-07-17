import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useMemo,
} from "react";
import { type CommentOps, makeCommentOps } from "../domain/comments";
import { renameWithTags } from "../domain/parseMessage";
import {
  moveSubitem,
  moveTopLevel,
  sortDoneToBottom,
  sortStarredToTop,
  sortSubitemsDoneToBottom,
  sortSubitemsStarredToTop,
} from "../domain/selectors";
import { subitemDrafts } from "../domain/subitems";
import type { Horizon, Status, TodoItem } from "../domain/types";
import { newString } from "../lib/hqid7";
import { animateViewTransition } from "../lib/viewTransition";
import { store } from "../store";
import {
  draftOf,
  makeMutatorFactories,
  makeTagMutators,
} from "./mutatorHelpers";

interface Params {
  /** Facade-owned items state + its live mirror (mutators read/write both). */
  items: TodoItem[];
  itemsRef: MutableRefObject<TodoItem[]>;
  setItems: Dispatch<SetStateAction<TodoItem[]>>;
  notify: (text: string, tone?: "info" | "error") => void;
  /** Current selected horizon — quick-add lands here. */
  horizon: Horizon;
  refresh: () => Promise<void>;
  refreshTimeline: () => Promise<void>;
  /** App-owned inline-edit target — quick-add follows the new row into edit mode. */
  setEditingItemId: Dispatch<SetStateAction<string | null>>;
  /** App-owned board cursor — quick-add lands it on the new row. */
  setCursorId: Dispatch<SetStateAction<string | null>>;
  /** App-owned expanded set — quick-add-subitem reveals the parent. */
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
}

// Every optimistic (apply-locally → write → reconcile → roll-back-on-failure)
// mutator over the TodoItem list, plus the create paths (quick-add / subitems).
// State stays facade-owned (useTodaylyData) — this hook only gets the setters.
export function useItemMutators({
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
}: Params) {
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
    [itemsRef, setItems, notify, refreshTimeline],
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
    [itemsRef, patch],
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
    [itemsRef, patch],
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
    [itemsRef, patch],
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
    [itemsRef, setItems, notify, refreshTimeline],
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
    [itemsRef, setItems, notify, refreshTimeline],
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

  // The shared trunk of every bulk order write — the drag reorders and the
  // one-shot sorts below: apply `transform` to the live items (a transform that
  // returns the snapshot unchanged is a no-op), set the result optimistically
  // (`animate` wraps it in a view transition — rows carry a
  // `view-transition-name`; the store write stays outside the transition),
  // persist the id order via `store.reorder`, and roll back on failure.
  // `topLevelOnly` persists only the top-level id order (children keep their
  // existing order); the sibling-scoped writes send the full order so
  // `store.reorder` ranks the siblings too.
  const persistOrder = useCallback(
    (
      transform: (items: TodoItem[]) => TodoItem[],
      opts: {
        label: string;
        toast: string;
        animate?: boolean;
        topLevelOnly?: boolean;
      },
    ) => {
      const snapshot = itemsRef.current;
      const next = transform(snapshot);
      if (next === snapshot) return;
      if (opts.animate) animateViewTransition(() => setItems(next));
      else setItems(next);
      const ranked = opts.topLevelOnly
        ? next.filter((it) => !it.parentId)
        : next;
      store.reorder(ranked.map((it) => it.id)).catch((err) => {
        console.error(`Todaily: ${opts.label} failed — rolling back`, err);
        setItems(snapshot);
        notify(opts.toast, "error");
      });
    },
    [itemsRef, setItems, notify],
  );

  const reorder = useCallback(
    (dragId: string, targetId: string) =>
      persistOrder((its) => moveTopLevel(its, dragId, targetId), {
        label: "reorder",
        toast: "Reorder failed — reverted.",
        topLevelOnly: true,
      }),
    [persistOrder],
  );

  // Reorder one parent's subitems (the detail page's subitem drag), moving
  // `dragId` to `targetId`'s slot among its siblings.
  const reorderSubitems = useCallback(
    (dragId: string, targetId: string) =>
      persistOrder((its) => moveSubitem(its, dragId, targetId), {
        label: "reorder subitems",
        toast: "Reorder failed — reverted.",
      }),
    [persistOrder],
  );

  // One-shot reorder of the currently visible List rows so done items sink to
  // the bottom of the tab (a bulk manual reorder, persisted like a drag —
  // SPEC#status-and-horizon). `visibleTopIds` are the tab's top-level rows in
  // display order; off-horizon and filtered-out items keep their slot.
  const sortDoneToBottom_ = useCallback(
    (visibleTopIds: string[]) =>
      persistOrder((its) => sortDoneToBottom(its, visibleTopIds), {
        label: "sort-done",
        toast: "Sort failed — reverted.",
        animate: true,
        topLevelOnly: true,
      }),
    [persistOrder],
  );

  // One-shot reorder of the currently visible List rows so starred items rise to
  // the top of the tab — the mirror of `sortDoneToBottom_`.
  const sortStarredToTop_ = useCallback(
    (visibleTopIds: string[]) =>
      persistOrder((its) => sortStarredToTop(its, visibleTopIds), {
        label: "sort-starred",
        toast: "Sort failed — reverted.",
        animate: true,
        topLevelOnly: true,
      }),
    [persistOrder],
  );

  // One-shot reorder of a parent's subitems so finished ones sink to the bottom
  // of the detail page's Subitems section (open → done → dropped bands) —
  // mirrors `sortDoneToBottom_` but scoped to one parent's siblings
  // (SPEC#sub-todos).
  const sortSubitemsDoneToBottom_ = useCallback(
    (parentId: string) =>
      persistOrder((its) => sortSubitemsDoneToBottom(its, parentId), {
        label: "sort subitems",
        toast: "Sort failed — reverted.",
        animate: true,
      }),
    [persistOrder],
  );

  // One-shot reorder of a parent's subitems so starred ones rise to the top of
  // the detail page's Subitems section (starred → the rest bands) — mirrors
  // `sortSubitemsDoneToBottom_` (SPEC#sub-todos).
  const sortSubitemsStarredToTop_ = useCallback(
    (parentId: string) =>
      persistOrder((its) => sortSubitemsStarredToTop(its, parentId), {
        label: "sort subitems (starred)",
        toast: "Sort failed — reverted.",
        animate: true,
      }),
    [persistOrder],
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

  return {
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
  };
}
