// Keyboard cursor navigation. Pure movement math over
// the board's *visual* row order — kept separate from the `boardNodes`
// parent/child shape because the cursor walks rows exactly as the List renders
// them (top row → its expanded children), not the tree. App owns the cursor id
// (not an index), so these helpers re-resolve it whenever the underlying list
// changes (toggle done, filter, delete).

import type { BoardNode } from "./selectors";
import type { EntryLog, LogEntry } from "./types";

// The visual DOM order of List row ids, matching exactly
// how `ListView` renders: each node's own row, then — for an expanded top-level
// node — its child rows (the description block has no cursor, so it is skipped).
// Detached cross-horizon child nodes carry no children and contribute just their
// own row.
export function flattenListOrder(
  nodes: BoardNode[],
  expanded: Set<string>,
): string[] {
  const order: string[] = [];
  for (const node of nodes) {
    order.push(node.item.id);
    // Only top-level nodes hold children; a detached child node's `parent` is
    // set and it renders flat. Children show only while the node is expanded.
    if (node.parent === null && expanded.has(node.item.id)) {
      for (const child of node.children) order.push(child.id);
    }
  }
  return order;
}

// The keyboard cursor order for a thread: each item's own id, followed by its
// reply ids — so every reply is its own focus stop, matching the indented thread
// rendered under each item. `getReplies` lets each caller decide which items
// carry replies (e.g. only activity log entries do).
export function flattenThreadOrder<T extends { id: string }>(
  items: T[],
  getReplies: (item: T) => { id: string }[],
): string[] {
  const order: string[] = [];
  for (const item of items) {
    order.push(item.id);
    for (const reply of getReplies(item)) order.push(reply.id);
  }
  return order;
}

// The keyboard cursor order for the activity-log timeline: each entry's own id,
// followed by an activity note's reply ids, matching the indented thread rendered
// under the note in TimelinePane. System lines carry no replies.
export function flattenTimelineOrder(entries: LogEntry[]): string[] {
  return flattenThreadOrder(entries, (en) =>
    en.kind === "activity" ? (en.replies ?? []) : [],
  );
}

// The keyboard cursor order for a Comments pane: each entry's own id, followed
// by its reply ids, matching the indented thread rendered under it. System
// milestones are cursor stops too (so they can be deleted), but carry no replies.
export function flattenCommentOrder(entries: EntryLog[]): string[] {
  return flattenThreadOrder(entries, (e) =>
    e.kind === "system" ? [] : (e.replies ?? []),
  );
}

// The id one step from `current` in `dir` (+1 down / -1 up), clamped at the
// ends. With no current cursor, land on the first (down) or last (up) row so the
// first arrow press always picks a sensible end.
export function nextCursor(
  order: string[],
  current: string | null,
  dir: 1 | -1,
): string | null {
  if (order.length === 0) return null;
  if (current == null) return dir === 1 ? order[0] : order[order.length - 1];
  const i = order.indexOf(current);
  if (i < 0) return dir === 1 ? order[0] : order[order.length - 1];
  const j = i + dir;
  if (j < 0 || j >= order.length) return current; // clamp — don't wrap
  return order[j];
}

// Keep the cursor valid after the visible list changes: if `current` still
// exists, keep it; if it vanished (delete / filter change), fall back to the row
// that now occupies its old slot in the new order (or the new last row when the
// old slot is past the end) — so the cursor never points at a gone row.
export function resolveCursor(
  nextOrder: string[],
  prevOrder: string[],
  current: string | null,
): string | null {
  if (current == null) return null;
  if (nextOrder.includes(current)) return current;
  if (nextOrder.length === 0) return null;
  const prevIndex = prevOrder.indexOf(current);
  if (prevIndex < 0) return nextOrder[0];
  return nextOrder[Math.min(prevIndex, nextOrder.length - 1)];
}

// --- Kanban 2-D grid navigation (design SPEC#non-goals) ----------
// The Kanban cursor walks a grid: `grid[col]` is one status column's vertical
// list of card ids (columns in `STATUS_ORDER`). Like the List cursor, App holds
// the cursor id (not a position) plus a remembered vertical index so horizontal
// moves clamp to a short column yet restore the row in a tall one (spreadsheet
// behavior).

export type KanbanDir = "up" | "down" | "left" | "right";

// The (column, row) of `id` in the grid, or null when it isn't on the board.
export function findKanbanPos(
  grid: string[][],
  id: string | null,
): { col: number; row: number } | null {
  if (id == null) return null;
  for (let col = 0; col < grid.length; col++) {
    const row = grid[col].indexOf(id);
    if (row >= 0) return { col, row };
  }
  return null;
}

// The first card id in the grid (column-major), or null when every column is
// empty — where a fresh cursor lands.
function firstCard(grid: string[][]): string | null {
  for (const col of grid) if (col.length > 0) return col[0];
  return null;
}

// Move the Kanban cursor one step. `desiredRow` is the remembered vertical index
// (updated by up/down, preserved across left/right so the cursor returns to it
// in a taller column). Returns the new cursor id and the row to remember.
// Up/down clamp within the current column; left/right step to the nearest
// non-empty column in that direction (empty columns are skipped — there is no
// header cursor yet), clamping `desiredRow` to the target column's length. With
// no current cursor (or one no longer on the board), lands on the first card.
export function kanbanMove(
  grid: string[][],
  current: string | null,
  dir: KanbanDir,
  desiredRow: number,
): { id: string | null; row: number } {
  const pos = findKanbanPos(grid, current);
  if (!pos) {
    const id = firstCard(grid);
    return { id, row: id ? 0 : desiredRow };
  }
  const { col, row } = pos;
  if (dir === "down" || dir === "up") {
    const next = dir === "down" ? row + 1 : row - 1;
    const clamped = Math.max(0, Math.min(next, grid[col].length - 1));
    return { id: grid[col][clamped], row: clamped };
  }
  // left / right — step over empty columns, keeping the remembered row.
  const step = dir === "right" ? 1 : -1;
  for (let c = col + step; c >= 0 && c < grid.length; c += step) {
    if (grid[c].length > 0) {
      const r = Math.min(desiredRow, grid[c].length - 1);
      return { id: grid[c][r], row: desiredRow };
    }
  }
  return { id: current, row: desiredRow }; // no non-empty column that way
}
