// Keyboard cursor navigation (PLAN-KEYBOARD Layer 2). Pure movement math over
// the board's *visual* row order — kept separate from the `boardNodes`
// parent/child shape because the cursor walks rows exactly as the List renders
// them (top row → its expanded children), not the tree. App owns the cursor id
// (not an index), so these helpers re-resolve it whenever the underlying list
// changes (toggle done, filter, delete).

import type { BoardNode } from "./selectors";

// The visual DOM order of List row ids (PLAN-KEYBOARD Phase A), matching exactly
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
