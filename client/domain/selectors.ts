import type { Horizon, Status, TodoItem } from "./types";
import { STATUS_ORDER, TERMINAL_STATUSES } from "./types";

const TERMINAL = new Set<Status>(TERMINAL_STATUSES);
const isTerminal = (status: Status): boolean => TERMINAL.has(status);

export interface Filters {
  starredOnly: boolean;
  // Hide finished work: drops terminal items (done OR dropped) AND the
  // (single-level) children of a terminal parent, so a completed or abandoned
  // project takes its whole subtree off the board.
  hideDone: boolean;
}

// Ids of every terminal item — done OR dropped (SPEC#status-and-horizon) —
// computed from the FULL item set so `applyFilters` can hide the children of a
// terminal parent even when the subset it filters (e.g. a horizon-scoped Kanban
// column) doesn't contain that parent. Sub-todos nest a single level
// (SPEC#sub-todos), so a direct-parent lookup is enough.
export function terminalItemIds(items: TodoItem[]): Set<string> {
  return new Set(
    items.filter((it) => isTerminal(it.status)).map((it) => it.id),
  );
}

export function applyFilters(
  items: TodoItem[],
  f: Filters,
  terminalIds?: Set<string>,
): TodoItem[] {
  return items.filter((it) => {
    if (f.starredOnly && !it.starred) return false;
    if (f.hideDone) {
      if (isTerminal(it.status)) return false;
      if (it.parentId && terminalIds?.has(it.parentId)) return false;
    }
    return true;
  });
}

export function byHorizon(items: TodoItem[], horizon: Horizon): TodoItem[] {
  return items.filter((it) => it.horizon === horizon);
}

// Per-horizon occupancy for the selector-button indicator (SPEC#timeline):
// "empty" — no items on the horizon; "done" — items exist but all are done;
// "open" — at least one item is still unfinished; "starred" — at least one of
// those unfinished items is starred (the strongest cue, rendered red). Computed
// from the full item set so the star filter doesn't hide the dot. Priority on
// collision: starred > open > done > empty.
export type HorizonOccupancy = "empty" | "done" | "open" | "starred";

export function horizonOccupancy(
  items: TodoItem[],
): Record<Horizon, HorizonOccupancy> {
  const out = {} as Record<Horizon, HorizonOccupancy>;
  for (const it of items) {
    const cur = out[it.horizon] ?? "empty";
    // Both terminal statuses (done / dropped) count as finished, not open — a
    // horizon holding only terminal items must never show an "open" / "starred"
    // dot (a starred-but-dropped item is still finished work).
    if (!isTerminal(it.status)) {
      // An unfinished starred item outranks everything; a plain unfinished
      // item is "open" but must never downgrade an already-flagged "starred".
      if (it.starred) out[it.horizon] = "starred";
      else if (cur !== "starred") out[it.horizon] = "open";
    } else if (cur === "empty") {
      out[it.horizon] = "done";
    }
  }
  return out;
}

// (Archived items no longer live in `items` — they are sourced from the
// `archived.md` index via `store.archivedRefs()` — so the former
// `archivedItems(items)` selector was removed.)

export function childMap(items: TodoItem[]): Map<string, TodoItem[]> {
  const map = new Map<string, TodoItem[]>();
  for (const it of items) {
    if (!it.parentId) continue;
    const arr = map.get(it.parentId) ?? [];
    arr.push(it);
    map.set(it.parentId, arr);
  }
  return map;
}

// Valid re-parent targets for `itemId` (SPEC#sub-todos): top-level items only
// (sub-todos nest a single level, so a parent must not itself be a child),
// excluding the item itself. Whether `itemId` is *allowed* to be nested at all
// (it must have no children of its own) is a separate check the caller makes —
// this just lists who could be its parent. Preserves `items` order so the picker
// mirrors the board. Archived items aren't in `items`, so they're already out.
export function parentCandidates(
  items: TodoItem[],
  itemId: string,
): TodoItem[] {
  return items.filter((it) => it.id !== itemId && it.parentId === null);
}

export interface BoardNode {
  item: TodoItem;
  // A top-level node carries ALL its children (any horizon), so a Someday
  // project still lists its Today subtask under it. A detached cross-horizon
  // child node carries none.
  children: TodoItem[];
  // Set only on a detached child node — the parent (living on another horizon),
  // for a breadcrumb back to the project. `null` for top-level nodes.
  parent: TodoItem | null;
}

// Rows for a List horizon tab (SPEC#sub-todos). A top-level item shows on its own
// horizon, carrying ALL its children regardless of the children's horizon (the
// renderer tags a child whose horizon differs with a horizon pill). A child
// whose own horizon is this tab but whose parent lives elsewhere shows as its
// own row, tagged with `parent` for a breadcrumb back to the project — so a
// Someday project's Today subtask appears on the Today tab without losing its
// context, instead of floating as a bare orphan. Detached child rows are
// gathered AFTER all top-level rows so they sink to the bottom of the tab
// rather than interleaving by their parent's array position.
export function boardTree(items: TodoItem[], horizon: Horizon): BoardNode[] {
  const children = childMap(items);
  const byId = new Map(items.map((it) => [it.id, it]));
  const topNodes: BoardNode[] = [];
  const detachedNodes: BoardNode[] = [];
  for (const it of items) {
    if (!it.parentId) {
      if (it.horizon === horizon) {
        topNodes.push({
          item: it,
          children: children.get(it.id) ?? [],
          parent: null,
        });
      }
    } else if (it.horizon === horizon) {
      const parent = byId.get(it.parentId) ?? null;
      // Skip when the parent is on this same tab — the child already shows
      // nested under it there.
      if (!parent || parent.horizon !== horizon) {
        detachedNodes.push({ item: it, children: [], parent });
      }
    }
  }
  return [...topNodes, ...detachedNodes];
}

// Rebuild the item array to match `topOrder` (top-level ids in their new
// display order), keeping each parent's children adjacent right after it.
// `childrenOf` defaults to the items' own child order; a caller that re-ranks
// siblings too (storeCore's `reorder`) passes its pre-sorted map. Ids absent
// from `topOrder` (and children of a missing parent) keep their relative order
// at the end. Returns a new array.
export function rebuildWithChildrenAdjacent(
  items: TodoItem[],
  topOrder: string[],
  childrenOf: Map<string, TodoItem[]> = childMap(items),
): TodoItem[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const out: TodoItem[] = [];
  for (const id of topOrder) {
    const parent = byId.get(id);
    if (parent) out.push(parent);
    for (const c of childrenOf.get(id) ?? []) out.push(c);
  }
  for (const it of items) if (!out.includes(it)) out.push(it);
  return out;
}

// One-shot banded reorder of the rows currently visible in a List horizon tab.
// `visibleTopIds` is those top-level rows in display order (detached
// cross-horizon child rows are excluded — they're not reorderable); `band`
// ranks each row (undefined when the id isn't in `items`), and rows settle
// into ascending bands, each band keeping its relative order (stable sort).
// The reordered ids drop back into the same slots the visible rows occupied so
// off-horizon items don't shift, and children stay adjacent to their parent.
function reorderVisibleTop(
  items: TodoItem[],
  visibleTopIds: string[],
  band: (it: TodoItem | undefined) => number,
): TodoItem[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const visible = new Set(visibleTopIds);
  const queue = visibleTopIds
    .map((id) => [id, band(byId.get(id))] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => id);

  // Walk the full top-level order, dropping the reordered ids back into the
  // same slots the visible rows occupied so off-horizon items don't shift.
  let qi = 0;
  const order = items
    .filter((it) => !it.parentId)
    .map((it) => (visible.has(it.id) ? queue[qi++] : it.id));
  return rebuildWithChildrenAdjacent(items, order);
}

// One-shot banded reorder scoped to a single parent's subitems (the detail
// page's Subitems section) — the sibling-level mirror of `reorderVisibleTop`.
// Siblings settle into ascending bands (stable sort), and each sibling slot is
// refilled in place like `moveSubitem`, so the parent and unrelated rows keep
// their array slot. Returns `items` unchanged when nothing moves.
function reorderSiblings(
  items: TodoItem[],
  parentId: string,
  band: (it: TodoItem) => number,
): TodoItem[] {
  const siblings = items.filter((it) => it.parentId === parentId);
  const order = siblings
    .map((it) => [it, band(it)] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([it]) => it);
  if (order.every((it, i) => it === siblings[i])) return items;

  let si = 0;
  return items.map((it) =>
    it.parentId === parentId ? (order[si++] ?? it) : it,
  );
}

// Reorder top-level items by moving `dragId` to just before `targetId`,
// keeping each parent's children adjacent. Returns a new array.
export function moveTopLevel(
  items: TodoItem[],
  dragId: string,
  targetId: string,
): TodoItem[] {
  const topIds = items.filter((it) => !it.parentId).map((it) => it.id);
  const from = topIds.indexOf(dragId);
  const to = topIds.indexOf(targetId);
  if (from < 0 || to < 0) return items;

  const order = [...topIds];
  order.splice(from, 1);
  order.splice(to, 0, dragId);
  return rebuildWithChildrenAdjacent(items, order);
}

// Reorder one parent's subitems by moving `dragId` to just before `targetId`,
// among siblings of the same parent (the detail page's subitem drag). Returns a
// new array with the sibling slots refilled in the new order; every other item
// keeps its slot, so the parent and unrelated rows don't move. A no-op (returns
// `items` unchanged) when the two ids aren't subitems of the same parent.
export function moveSubitem(
  items: TodoItem[],
  dragId: string,
  targetId: string,
): TodoItem[] {
  const drag = items.find((it) => it.id === dragId);
  const target = items.find((it) => it.id === targetId);
  const parentId = drag?.parentId;
  if (!drag || !target || parentId == null || target.parentId !== parentId)
    return items;

  const siblingIds = items
    .filter((it) => it.parentId === parentId)
    .map((it) => it.id);
  const from = siblingIds.indexOf(dragId);
  const to = siblingIds.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return items;

  const order = [...siblingIds];
  order.splice(from, 1);
  order.splice(to, 0, dragId);

  // Refill each sibling slot in place with the next id from the new order, so
  // siblings stay where they were as a group and only their order changes.
  const byId = new Map(items.map((it) => [it.id, it]));
  let si = 0;
  return items.map((it) =>
    it.parentId === parentId ? (byId.get(order[si++]) ?? it) : it,
  );
}

// One-shot "sink finished to the bottom" reorder, scoped to the rows currently
// visible in a List horizon tab. `visibleTopIds` is those top-level rows in
// display order (detached cross-horizon child rows are excluded — they're not
// reorderable). Rows sink into three stable bands — still-open first, then
// `done`, then `dropped` — so finished work settles below active work and the
// "decided not to do" pile sits beneath the accomplishments. Every other
// top-level item (other horizons, filtered out) keeps its array slot. Like
// `moveTopLevel`, children stay adjacent to their parent. Returns a new array.
export function sortDoneToBottom(
  items: TodoItem[],
  visibleTopIds: string[],
): TodoItem[] {
  // Stable three-way partition: open rows, then done, then dropped.
  return reorderVisibleTop(items, visibleTopIds, (it) =>
    !isTerminal(it?.status ?? "inbox") ? 0 : it?.status === "done" ? 1 : 2,
  );
}

// One-shot "raise starred to the top" reorder, scoped to the rows currently
// visible in a List horizon tab — the mirror of `sortDoneToBottom`. `starred` is
// a standalone pin (SPEC), independent of status, so this is a stable two-way
// partition: starred rows first, then everyone else, each band keeping its
// relative order. `visibleTopIds` is those visible top-level rows in display
// order; every other top-level item (other horizons, filtered out) keeps its
// array slot, and children stay adjacent to their parent. Returns a new array.
export function sortStarredToTop(
  items: TodoItem[],
  visibleTopIds: string[],
): TodoItem[] {
  // Stable two-way partition: starred rows first, then the rest.
  return reorderVisibleTop(items, visibleTopIds, (it) =>
    (it?.starred ?? false) ? 0 : 1,
  );
}

// One-shot "sink finished to the bottom" reorder scoped to a single parent's
// subitems (the detail page's Subitems section). Siblings settle into three
// stable bands — still-open first, then `done`, then `dropped` — mirroring the
// List pane's `sortDoneToBottom`, but ranked among siblings only. Each sibling
// slot is refilled in place like `moveSubitem`, so the parent and unrelated
// rows keep their array slot. Returns `items` unchanged when nothing moves.
export function sortSubitemsDoneToBottom(
  items: TodoItem[],
  parentId: string,
): TodoItem[] {
  // Stable three-way partition: open rows, then done, then dropped.
  return reorderSiblings(items, parentId, (it) =>
    !isTerminal(it.status) ? 0 : it.status === "done" ? 1 : 2,
  );
}

// One-shot "raise starred to the top" reorder scoped to a single parent's
// subitems (the detail page's Subitems section) — the mirror of
// `sortSubitemsDoneToBottom`. Siblings settle into two stable bands, starred
// first then the rest, ranked among siblings only. Each sibling slot is refilled
// in place, so the parent and unrelated rows keep their array slot. Returns
// `items` unchanged when nothing moves.
export function sortSubitemsStarredToTop(
  items: TodoItem[],
  parentId: string,
): TodoItem[] {
  // Stable two-way partition: starred rows first, then the rest.
  return reorderSiblings(items, parentId, (it) => (it.starred ? 0 : 1));
}

export interface SubStat {
  total: number;
  done: number;
}

// Per-parent child counts (done / total), computed from the full item set so
// filters like "starred only" don't skew the numbers.
export function childStats(items: TodoItem[]): Map<string, SubStat> {
  const m = new Map<string, SubStat>();
  for (const it of items) {
    if (!it.parentId) continue;
    const s = m.get(it.parentId) ?? { total: 0, done: 0 };
    s.total++;
    if (it.status === "done") s.done++;
    m.set(it.parentId, s);
  }
  return m;
}

export interface KanbanColumn {
  status: Status;
  items: TodoItem[];
}

export function kanbanColumns(items: TodoItem[]): KanbanColumn[] {
  return STATUS_ORDER.map((status) => ({
    status,
    items: items.filter((it) => it.status === status),
  }));
}
