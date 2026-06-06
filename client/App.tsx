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
import type {
  Horizon,
  Item,
  NewItem,
  Size,
  Status,
  View,
} from "./domain/types";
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
  // The store is genuinely async in `ipc` mode (round-trips to main), so the
  // first load has a real loading state; failures surface as a transient toast.
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{
    text: string;
    tone: "info" | "error";
  } | null>(null);
  // The quick-capture input lives in the Toolbar; the global hotkey focuses it
  // (SPEC §6.3). `pendingCapture` defers the focus until the board (and thus the
  // Toolbar) is actually rendered after the hotkey navigates back from a detail
  // page or the loading state.
  const quickCaptureRef = useRef<HTMLInputElement>(null);
  const [pendingCapture, setPendingCapture] = useState(false);
  // A live mirror of `items` so mutators can read the current record without a
  // stale closure, and capture a precise snapshot for optimistic rollback.
  const itemsRef = useRef<Item[]>(items);
  itemsRef.current = items;

  // Transient notification (write-failure rollback, export result). Auto-clears.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback(
    (text: string, tone: "info" | "error" = "info") => {
      setToast({ text, tone });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 4000);
    },
    [],
  );

  // Pull the full dataset from the store into state — used for the initial load
  // and to re-sync after a main-initiated mutation (SPEC §4.4).
  const refresh = useCallback(
    () =>
      store
        .list()
        .then(setItems)
        .catch((err) => {
          console.error("Todaily: load failed", err);
          notify("Failed to load tasks.", "error");
        }),
    [notify],
  );

  // Respond to the global quick-capture hotkey (SPEC §6.3): show the active
  // board (leaving the detail page / Archived view) and flag the quick-capture
  // input to be focused once it has rendered.
  const focusCapture = useCallback(() => {
    navigate("#/");
    setArchived(false);
    setPendingCapture(true);
  }, []);

  // Load everything from the store on mount (SPEC §4.4), and subscribe to
  // main-initiated changes (archive-done, future import) so the board re-syncs
  // when main mutates the data itself (SPEC §4.4 / §6.3), plus the global
  // quick-capture hotkey. With the in-memory store these subscriptions are
  // no-ops; with IpcStore they listen on store-changed / focus-capture.
  useEffect(() => {
    let alive = true;
    store.list().then(
      (loaded) => {
        if (!alive) return;
        setItems(loaded);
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

  // Once the board is showing (not loading, not on a detail page), honor a
  // pending quick-capture focus request from the global hotkey (SPEC §6.3).
  useEffect(() => {
    if (!pendingCapture || loading || detailId) return;
    quickCaptureRef.current?.focus();
    setPendingCapture(false);
  }, [pendingCapture, loading, detailId]);

  // Mutators -----------------------------------------------------------------
  // Optimistic write (SPEC §4.4): apply to local state immediately, send the
  // change to the store, then reconcile with the authoritative Item it returns
  // (the store owns timestamps). Roll the one record back if the write fails.
  const patch = useCallback(
    (id: string, change: Partial<Item>) => {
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
          notify("Change failed — reverted.", "error");
        });
    },
    [notify],
  );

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

  // Manual end-of-day archive (SPEC §5.1): move all done items to the archived
  // horizon in the store, then re-sync. In `ipc` mode main also pushes a
  // store-changed (which re-syncs too) — both paths land on store.list(), so
  // the redundant refresh is harmless and keeps the in-memory store working.
  const archiveDone = useCallback(() => {
    store
      .archiveDone()
      .then(() => refresh())
      .catch((err) => {
        console.error("Todaily: archive-done failed", err);
        notify("Archive failed.", "error");
      });
  }, [refresh, notify]);

  // One-way export to disk (SPEC §8). `ipc`-only — resolves to null elsewhere.
  const exportAll = useCallback(() => {
    store
      .export()
      .then((summary) => {
        if (!summary) {
          notify("Export is only available in the desktop app.");
          return;
        }
        notify(`Exported ${summary.itemCount} items to ${summary.dir}.`);
      })
      .catch((err) => {
        console.error("Todaily: export failed", err);
        notify("Export failed.", "error");
      });
  }, [notify]);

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

  // Quick capture (SPEC §8): create a top-level task in the current horizon. The
  // store mints the id and stamps timestamps (SPEC §4.1), so the renderer sends a
  // bare NewItem and appends the authoritative Item it returns. Archived isn't a
  // valid target for a new task, so fall back to Today.
  const createItem = useCallback(
    (title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const draft: NewItem = {
        title: trimmed,
        detail: "",
        wiki: "",
        comments: [],
        status: "inbox",
        horizon: horizon === "archived" ? "today" : horizon,
        archivedAt: null,
        starred: false,
        size: null,
        tags: [],
        parentId: null,
      };
      store
        .create(draft)
        .then((created) => setItems((prev) => [...prev, created]))
        .catch((err) => {
          console.error("Todaily: create failed", err);
          notify("Could not add task.", "error");
        });
    },
    [horizon, notify],
  );

  // Remove an item and any of its sub-todos.
  const deleteItem = useCallback(
    (id: string) => {
      const snapshot = itemsRef.current;
      setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
      // The store cascades to sub-todos; the snapshot restores all of them.
      store.remove(id).catch((err) => {
        console.error("Todaily: remove failed — rolling back", err);
        setItems(snapshot);
        notify("Delete failed — reverted.", "error");
      });
    },
    [notify],
  );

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
        notify("Move failed — reverted.", "error");
      });
    },
    [notify],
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

  // A fixed transient notification, shared across the loading / detail / board
  // returns so a rollback or export message shows wherever the user is.
  const toastEl = toast ? (
    <div
      className={[
        "fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-lg",
        toast.tone === "error"
          ? "bg-red-600 text-white"
          : "bg-slate-800 text-white",
      ].join(" ")}
    >
      {toast.text}
    </div>
  ) : null;

  // Initial load (SPEC §8) — the `ipc` store starts empty and round-trips to
  // main, so show a spinner until the first list() resolves.
  if (loading) {
    return (
      <div className="grid h-screen place-items-center bg-white text-slate-400">
        <span className="text-sm">Loading…</span>
      </div>
    );
  }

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
        {toastEl}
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
        onArchiveDone={archiveDone}
        onExport={exportAll}
        onCreate={createItem}
        quickCaptureRef={quickCaptureRef}
      />

      <main className="flex-1 overflow-y-auto">
        {!archived && items.length === 0 ? (
          // Empty store (a fresh `ipc` install starts with no items) — SPEC §8.
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No tasks yet.</p>
          </div>
        ) : archived ? (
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
      {toastEl}
    </div>
  );
}

export default App;
