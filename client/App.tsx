import { useCallback, useEffect, useMemo, useState } from "react";
import "./index.css";
import { DetailPage } from "./components/DetailPage";
import { KanbanView } from "./components/KanbanView";
import { ListView } from "./components/ListView";
import { Toolbar } from "./components/Toolbar";
import { newString } from "./lib/hqid7";
import { seedItems } from "./mock/data";
import {
  applyFilters,
  byHorizon,
  childStats,
  type Filters,
  moveTopLevel,
} from "./mock/selectors";
import type { Horizon, Item, Size, Status, View } from "./mock/types";

// The mock treats this as "now" so edits show up as freshly updated.
const NOW_ISO = "2026-06-04T12:00:00+09:00";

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
  const [items, setItems] = useState<Item[]>(seedItems);
  const [view, setView] = useState<View>("list");
  const [horizon, setHorizon] = useState<Horizon>("today");
  const [filters, setFilters] = useState<Filters>({
    search: "",
    starredOnly: false,
    hideDone: false,
  });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const hash = useHashRoute();
  const detailId = hash.startsWith("#/item/")
    ? hash.slice("#/item/".length)
    : null;

  // Mutators -----------------------------------------------------------------
  const patch = useCallback((id: string, change: Partial<Item>) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, ...change, updatedAt: NOW_ISO } : it,
      ),
    );
  }, []);

  const changeStatus = useCallback(
    (id: string, status: Status) => patch(id, { status }),
    [patch],
  );

  const changeHorizon = useCallback(
    (id: string, h: Horizon) => patch(id, { horizon: h }),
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
      const comment = { id: newString(), body, createdAt: NOW_ISO };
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
    setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
  }, []);

  // Move a card to a new status, positioned next to its new neighbors.
  const moveCard = useCallback(
    (
      id: string,
      toStatus: Status,
      beforeId: string | null,
      afterId: string | null,
    ) => {
      setItems((prev) => {
        const dragged = prev.find((x) => x.id === id);
        if (!dragged) return prev;
        const moved = { ...dragged, status: toStatus, updatedAt: NOW_ISO };
        const rest = prev.filter((x) => x.id !== id);
        let at: number;
        if (beforeId) at = rest.findIndex((x) => x.id === beforeId);
        else if (afterId) {
          const ai = rest.findIndex((x) => x.id === afterId);
          at = ai >= 0 ? ai + 1 : rest.length;
        } else at = rest.length;
        if (at < 0) at = rest.length;
        rest.splice(at, 0, moved);
        return rest;
      });
    },
    [],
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
    setItems((prev) => moveTopLevel(prev, dragId, targetId));
  }, []);

  const openDetail = useCallback((id: string) => navigate(`#/item/${id}`), []);
  const backToBoard = useCallback(() => navigate("#/"), []);

  // Board data ---------------------------------------------------------------
  const boardItems = useMemo(
    () => applyFilters(byHorizon(items, horizon), filters),
    [items, horizon, filters],
  );

  // Sub-todo counts from the full item set (filters shouldn't skew them).
  const subStats = useMemo(() => childStats(items), [items]);

  const detailItem = items.find((x) => x.id === detailId) ?? null;

  // Detail page --------------------------------------------------------------
  if (detailId && detailItem) {
    return (
      <div className="min-h-screen bg-white text-slate-800">
        <DetailPage
          item={detailItem}
          subItems={items.filter((x) => x.parentId === detailItem.id)}
          onBack={backToBoard}
          onOpen={openDetail}
          onChangeStatus={changeStatus}
          onChangeHorizon={changeHorizon}
          onChangeSize={changeSize}
          onToggleStar={toggleStar}
          onAddTag={addTag}
          onRemoveTag={removeTag}
          onChangeDetail={changeDetail}
          onChangeWiki={changeWiki}
          onAddComment={addComment}
          onRemoveComment={removeComment}
        />
      </div>
    );
  }

  // Board --------------------------------------------------------------------
  return (
    <div className="flex h-screen flex-col bg-white text-slate-800">
      <Toolbar
        horizon={horizon}
        onHorizon={setHorizon}
        view={view}
        onView={setView}
        filters={filters}
        onFilters={setFilters}
      />

      <main className="flex-1 overflow-y-auto">
        {view === "list" ? (
          <ListView
            items={boardItems}
            expanded={expanded}
            subStats={subStats}
            onToggleExpand={toggleExpand}
            onOpen={openDetail}
            onRename={renameItem}
            onToggleDone={toggleDone}
            onChangeStatus={changeStatus}
            onChangeHorizon={changeHorizon}
            onChangeSize={changeSize}
            onToggleStar={toggleStar}
            onDelete={deleteItem}
            onReorder={reorder}
          />
        ) : (
          <KanbanView
            items={boardItems}
            subStats={subStats}
            onOpen={openDetail}
            onChangeStatus={changeStatus}
            onChangeSize={changeSize}
            onToggleStar={toggleStar}
            onMoveCard={moveCard}
          />
        )}
      </main>
    </div>
  );
}

export default App;
