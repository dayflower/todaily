import type { Horizon, Item, Status } from "./types";
import { STATUS_ORDER } from "./types";

export interface Filters {
  search: string;
  starredOnly: boolean;
  hideDone: boolean;
}

export function applyFilters(items: Item[], f: Filters): Item[] {
  return items.filter((it) => {
    if (f.starredOnly && !it.starred) return false;
    if (f.hideDone && it.status === "done") return false;
    if (f.search) {
      const q = f.search.toLowerCase();
      if (
        !it.title.toLowerCase().includes(q) &&
        !it.detail.toLowerCase().includes(q)
      )
        return false;
    }
    return true;
  });
}

export function byHorizon(items: Item[], horizon: Horizon): Item[] {
  return items.filter((it) => it.horizon === horizon);
}

// Top-level archived items, newest-archived first. Children are not shown
// independently here (the archived view is a flat, read-only list).
export function archivedItems(items: Item[]): Item[] {
  return items
    .filter((it) => it.horizon === "archived" && !it.parentId)
    .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));
}

export function childMap(items: Item[]): Map<string, Item[]> {
  const map = new Map<string, Item[]>();
  for (const it of items) {
    if (!it.parentId) continue;
    const arr = map.get(it.parentId) ?? [];
    arr.push(it);
    map.set(it.parentId, arr);
  }
  return map;
}

export interface TreeNode {
  item: Item;
  children: Item[];
}

// Top-level items in array order, each carrying its children. Children whose
// parent was filtered out are surfaced as their own top-level node.
export function listTree(items: Item[]): TreeNode[] {
  const children = childMap(items);
  const top = new Set(items.filter((it) => !it.parentId).map((it) => it.id));
  const nodes: TreeNode[] = [];
  for (const it of items) {
    if (!it.parentId) {
      nodes.push({ item: it, children: children.get(it.id) ?? [] });
    } else if (!top.has(it.parentId)) {
      nodes.push({ item: it, children: [] });
    }
  }
  return nodes;
}

// Reorder top-level items by moving `dragId` to just before `targetId`,
// keeping each parent's children adjacent. Returns a new array.
export function moveTopLevel(
  items: Item[],
  dragId: string,
  targetId: string,
): Item[] {
  const topIds = items.filter((it) => !it.parentId).map((it) => it.id);
  const from = topIds.indexOf(dragId);
  const to = topIds.indexOf(targetId);
  if (from < 0 || to < 0) return items;

  const order = [...topIds];
  order.splice(from, 1);
  order.splice(to, 0, dragId);

  const children = childMap(items);
  const byId = new Map(items.map((it) => [it.id, it]));
  const out: Item[] = [];
  for (const id of order) {
    const parent = byId.get(id);
    if (parent) out.push(parent);
    for (const c of children.get(id) ?? []) out.push(c);
  }
  for (const it of items) if (!out.includes(it)) out.push(it);
  return out;
}

export interface SubStat {
  total: number;
  done: number;
}

// Per-parent child counts (done / total), computed from the full item set so
// filters like "hide done" don't skew the numbers.
export function childStats(items: Item[]): Map<string, SubStat> {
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
  items: Item[];
}

export function kanbanColumns(items: Item[]): KanbanColumn[] {
  return STATUS_ORDER.map((status) => ({
    status,
    items: items.filter((it) => it.status === status),
  }));
}
