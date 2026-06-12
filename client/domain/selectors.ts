import type { Horizon, Item, Status } from "./types";
import { STATUS_ORDER } from "./types";

export interface Filters {
  starredOnly: boolean;
}

export function applyFilters(items: Item[], f: Filters): Item[] {
  return items.filter((it) => {
    if (f.starredOnly && !it.starred) return false;
    return true;
  });
}

export function byHorizon(items: Item[], horizon: Horizon): Item[] {
  return items.filter((it) => it.horizon === horizon);
}

// Per-horizon occupancy for the selector-button indicator (SPEC §5.10):
// "empty" — no items on the horizon; "done" — items exist but all are done;
// "open" — at least one item is still unfinished; "starred" — at least one of
// those unfinished items is starred (the strongest cue, rendered red). Computed
// from the full item set so the star filter doesn't hide the dot. Priority on
// collision: starred > open > done > empty.
export type HorizonOccupancy = "empty" | "done" | "open" | "starred";

export function horizonOccupancy(
  items: Item[],
): Record<Horizon, HorizonOccupancy> {
  const out = {} as Record<Horizon, HorizonOccupancy>;
  for (const it of items) {
    const cur = out[it.horizon] ?? "empty";
    if (it.status !== "done") {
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
// `archived.md` index via `store.archivedRefs()`, PLAN-FILE-STORAGE Phase 6 —
// so the former `archivedItems(items)` selector was removed.)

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

export interface BoardNode {
  item: Item;
  // A top-level node carries ALL its children (any horizon), so a Someday
  // project still lists its Today subtask under it. A detached cross-horizon
  // child node carries none.
  children: Item[];
  // Set only on a detached child node — the parent (living on another horizon),
  // for a breadcrumb back to the project. `null` for top-level nodes.
  parent: Item | null;
}

// Rows for a List horizon tab (SPEC §3.4). A top-level item shows on its own
// horizon, carrying ALL its children regardless of the children's horizon (the
// renderer tags a child whose horizon differs with a horizon pill). A child
// whose own horizon is this tab but whose parent lives elsewhere shows as its
// own row, tagged with `parent` for a breadcrumb back to the project — so a
// Someday project's Today subtask appears on the Today tab without losing its
// context, instead of floating as a bare orphan.
export function boardTree(items: Item[], horizon: Horizon): BoardNode[] {
  const children = childMap(items);
  const byId = new Map(items.map((it) => [it.id, it]));
  const nodes: BoardNode[] = [];
  for (const it of items) {
    if (!it.parentId) {
      if (it.horizon === horizon) {
        nodes.push({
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
        nodes.push({ item: it, children: [], parent });
      }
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
// filters like "starred only" don't skew the numbers.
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
