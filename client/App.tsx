import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./index.css";
import { ArchivedView } from "./components/ArchivedView";
import { DetailPage } from "./components/DetailPage";
import { HorizonView } from "./components/HorizonView";
import { KanbanView } from "./components/KanbanView";
import { ListView } from "./components/ListView";
import { Toolbar } from "./components/Toolbar";
import {
  applyFilters,
  archivedItems,
  byHorizon,
  childMap,
  childStats,
  type Filters,
  moveTopLevel,
} from "./domain/selectors";
import type { Horizon, Item, Size, Status, View } from "./domain/types";
import { newString } from "./lib/hqid7";
import { store } from "./store";

// Tiny hash router so the detail view is a real, back-button-able page.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

function navigate(hash: string) {
  window.location.hash = hash;
}

export function App() {
  const [items, setItems] = useState<Item[]>([]);
  // A live mirror of `items` so mutators can read the current record without a
  // stale closure, and capture a precise snapshot for optimistic rollback.
  const itemsRef = useRef<Item[]>(items);
  itemsRef.current = items;

  // Load everything from the store on mount (SPEC §4.4). With the in-memory
  // store this resolves immediately; with IpcStore it round-trips to main.
  useEffect(() => {
    let alive = true;
    store.list().then((loaded) => {
      if (alive) setItems(loaded);
    });
    return () => {
      alive = false;
    };
  }, []);

  const [view, setView] = useState<View>("list");
  const [horizon, setHorizon] = useState<Horizon>("today");
  const [filters, setFilters] = useState<Filters>({
    search: "",
    starredOnly: false,
  });
  // The read-only Archived view is a separate lens, orthogonal to list/kanban.
  const [archived, setArchived] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Remember the last list/kanban view so leaving the all-horizons board
  // returns to whichever board the user was last on.
  const lastBoardView = useRef<View>("list");
  const changeView = useCallback((v: View) => {
    if (v !== "horizon") lastBoardView.current = v;
    setView(v);
    setArchived(false); // picking a view leaves the Archived selection
  }, []);

  // Picking a horizon also drops out of the all-horizons board back to the
  // last list/kanban view, so the tabs double as an exit from horizon mode.
  // It also leaves Archived — horizons and Archived are one selection group.
  const selectHorizon = useCallback((h: Horizon) => {
    setHorizon(h);
    setView((v) => (v === "horizon" ? lastBoardView.current : v));
    setArchived(false);
  }, []);

  const hash = useHashRoute();
  const detailId = hash.startsWith("#/item/")
    ? hash.slice("#/item/".length)
    : null;

  // Mutators -----------------------------------------------------------------
  // Optimistic write (SPEC §4.4): apply to local state immediately, send the
  // change to the store, then reconcile with the authoritative Item it returns
  // (the store owns timestamps). Roll the one record back if the write fails.
  const patch = useCallback((id: string, change: Partial<Item>) => {
    const prevItem = itemsRef.current.find((x) => x.id === id);
    if (!prevItem) return;
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, ...change } : it)),
    );
    store
      .update(id, change)
      .then((authoritative) =>
        setItems((prev) =>
          prev.map((it) => (it.id === id ? authoritative : it)),
        ),
      )
      .catch((err) => {
        console.error("Todaily: update failed — rolling back", err);
        setItems((prev) => prev.map((it) => (it.id === id ? prevItem : it)));
      });
  }, []);

  const changeStatus = useCallback(
    (id: string, status: Status) => patch(id, { status }),
    [patch],
  );

  const changeHorizon = useCallback(
    (id: string, h: Horizon) => patch(id, { horizon: h }),
    [patch],
  );

  // Archiving is a horizon move to the terminal `archived` horizon, stamping
  // `archivedAt`. Restoring brings it back to the active board (SPEC §3.3).
  const archiveItem = useCallback(
    // The store stamps `archivedAt` on the move into the archived horizon.
    (id: string) => patch(id, { horizon: "archived" }),
    [patch],
  );

  const restoreItem = useCallback(
    // Leaving the archived horizon clears `archivedAt` in the store.
    (id: string) => patch(id, { status: "inbox", horizon: "today" }),
    [patch],
  );

  const changeSize = useCallback(
    (id: string, size: Size) => patch(id, { size }),
    [patch],
  );

  const addTag = useCallback(
    (id: string, tag: string) => {
      const it = items.find((x) => x.id === id);
      if (it && !it.tags.includes(tag)) patch(id, { tags: [...it.tags, tag] });
    },
    [items, patch],
  );

  const removeTag = useCallback(
    (id: string, tag: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { tags: it.tags.filter((t) => t !== tag) });
    },
    [items, patch],
  );

  const changeDetail = useCallback(
    (id: string, detail: string) => patch(id, { detail }),
    [patch],
  );

  const changeWiki = useCallback(
    (id: string, wiki: string) => patch(id, { wiki }),
    [patch],
  );

  const addComment = useCallback(
    (id: string, body: string) => {
      const it = items.find((x) => x.id === id);
      if (!it) return;
      // Comments are embedded objects the store treats opaquely (its diff only
      // tracks scalar item fields), so the renderer mints their id + timestamp.
      const comment = {
        id: newString(),
        body,
        createdAt: new Date().toISOString(),
      };
      patch(id, { comments: [...it.comments, comment] });
    },
    [items, patch],
  );

  const removeComment = useCallback(
    (id: string, commentId: string) => {
      const it = items.find((x) => x.id === id);
      if (it)
        patch(id, { comments: it.comments.filter((c) => c.id !== commentId) });
    },
    [items, patch],
  );

  const toggleStar = useCallback(
    (id: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { starred: !it.starred });
    },
    [items, patch],
  );

  const toggleDone = useCallback(
    (id: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { status: it.status === "done" ? "inbox" : "done" });
    },
    [items, patch],
  );

  const renameItem = useCallback(
    (id: string, title: string) => patch(id, { title }),
    [patch],
  );

  // Remove an item and any of its sub-todos.
  const deleteItem = useCallback((id: string) => {
    const snapshot = itemsRef.current;
    setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
    // The store cascades to sub-todos; the snapshot restores all of them.
    store.remove(id).catch((err) => {
      console.error("Todaily: remove failed — rolling back", err);
      setItems(snapshot);
    });
  }, []);

  // Reposition an item next to its new neighbors, optionally changing a field
  // (status for kanban, horizon for the horizon board). One minimal move.
  const repositionItem = useCallback(
    (
      id: string,
      change: Partial<Item>,
      beforeId: string | null,
      afterId: string | null,
    ) => {
      const snapshot = itemsRef.current;
      const dragged = snapshot.find((x) => x.id === id);
      if (!dragged) return;
      const moved = { ...dragged, ...change };
      const rest = snapshot.filter((x) => x.id !== id);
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
      Promise.all(writes).catch((err) => {
        console.error("Todaily: move failed — rolling back", err);
        setItems(snapshot);
      });
    },
    [],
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

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const reorder = useCallback((dragId: string, targetId: string) => {
    const snapshot = itemsRef.current;
    const next = moveTopLevel(snapshot, dragId, targetId);
    setItems(next);
    const orderedIds = next.filter((it) => !it.parentId).map((it) => it.id);
    store.reorder(orderedIds).catch((err) => {
      console.error("Todaily: reorder failed — rolling back", err);
      setItems(snapshot);
    });
  }, []);

  const openDetail = useCallback((id: string) => navigate(`#/item/${id}`), []);
  const backToBoard = useCallback(() => navigate("#/"), []);

  // Board data ---------------------------------------------------------------
  // The horizon board spans all horizons (that's the point — it's where you
  // move items between them) and shows only top-level rows. List / Kanban stay
  // scoped to the horizon picked in the toolbar.
  const boardItems = useMemo(
    () =>
      view === "horizon"
        ? applyFilters(
            // The all-horizons board spans active horizons only — archived
            // items live in their own view, never on a board.
            items.filter((it) => !it.parentId && it.horizon !== "archived"),
            filters,
          )
        : applyFilters(byHorizon(items, horizon), filters),
    [items, horizon, filters, view],
  );

  // Archived items (read-only view), filtered + newest-archived first.
  const archivedList = useMemo(
    () => applyFilters(archivedItems(items), filters),
    [items, filters],
  );

  // Sub-todo counts (badge) and the children themselves (hover popover), both
  // from the full item set so filters don't skew them.
  const subStats = useMemo(() => childStats(items), [items]);
  const subItems = useMemo(() => childMap(items), [items]);

  const detailItem = items.find((x) => x.id === detailId) ?? null;

  // Detail page --------------------------------------------------------------
  if (detailId && detailItem) {
    const parent = detailItem.parentId
      ? (items.find((x) => x.id === detailItem.parentId) ?? null)
      : null;
    return (
      <div className="min-h-screen bg-white text-slate-800">
        <DetailPage
          item={detailItem}
          parent={parent}
          subItems={items.filter((x) => x.parentId === detailItem.id)}
          onBack={backToBoard}
          onOpen={openDetail}
          onChangeStatus={changeStatus}
          onChangeHorizon={changeHorizon}
          onChangeSize={changeSize}
          onToggleStar={toggleStar}
          onRename={renameItem}
          onToggleDone={toggleDone}
          onDelete={deleteItem}
          onAddTag={addTag}
          onRemoveTag={removeTag}
          onChangeDetail={changeDetail}
          onChangeWiki={changeWiki}
          onAddComment={addComment}
          onRemoveComment={removeComment}
          onArchive={archiveItem}
          onRestore={restoreItem}
          readOnly={detailItem.horizon === "archived"}
        />
      </div>
    );
  }

  // Board --------------------------------------------------------------------
  return (
    <div className="flex h-screen flex-col bg-white text-slate-800">
      <Toolbar
        horizon={horizon}
        onHorizon={selectHorizon}
        view={view}
        onView={changeView}
        filters={filters}
        onFilters={setFilters}
        archived={archived}
        onToggleArchived={() => setArchived((a) => !a)}
      />

      <main className="flex-1 overflow-y-auto">
        {archived ? (
          <ArchivedView
            items={archivedList}
            onOpen={openDetail}
            onRestore={restoreItem}
          />
        ) : view === "list" ? (
          <ListView
            items={boardItems}
            expanded={expanded}
            subStats={subStats}
            subItems={subItems}
            onToggleExpand={toggleExpand}
            onOpen={openDetail}
            onRename={renameItem}
            onToggleDone={toggleDone}
            onChangeStatus={changeStatus}
            onChangeHorizon={changeHorizon}
            onChangeSize={changeSize}
            onToggleStar={toggleStar}
            onDelete={deleteItem}
            onArchive={archiveItem}
            onReorder={reorder}
          />
        ) : view === "kanban" ? (
          <KanbanView
            items={boardItems}
            subStats={subStats}
            subItems={subItems}
            onOpen={openDetail}
            onChangeStatus={changeStatus}
            onChangeSize={changeSize}
            onToggleStar={toggleStar}
            onMoveCard={moveCard}
          />
        ) : (
          <HorizonView
            items={boardItems}
            subStats={subStats}
            subItems={subItems}
            onOpen={openDetail}
            onChangeStatus={changeStatus}
            onChangeSize={changeSize}
            onToggleStar={toggleStar}
            onToggleDone={toggleDone}
            onMoveHorizon={moveHorizon}
          />
        )}
      </main>
    </div>
  );
}

export default App;
