import { describe, expect, test } from "vitest";
import {
  applyFilters,
  boardTree,
  horizonOccupancy,
  moveSubitem,
  parentCandidates,
  sortDoneToBottom,
  sortStarredToTop,
  sortSubitemsDoneToBottom,
  sortSubitemsStarredToTop,
  terminalItemIds,
} from "./selectors";
import type { Horizon, TodoItem } from "./types";

function item(over: Partial<TodoItem> & { id: string }): TodoItem {
  return {
    title: over.id,
    description: "",
    notes: "",
    logs: [],
    status: "inbox",
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    completedAt: null,
    droppedAt: null,
    starred: false,
    urgent: false,
    important: false,
    size: null,
    due: null,
    tags: [],
    parentId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

const ids = (h: Horizon, items: TodoItem[]) =>
  boardTree(items, h).map((n) => ({
    id: n.item.id,
    children: n.children.map((c) => c.id),
    parent: n.parent?.id ?? null,
  }));

describe("boardTree", () => {
  test("a top-level item carries ALL children regardless of their horizon", () => {
    const items = [
      item({ id: "p", horizon: "someday" }),
      item({ id: "c1", parentId: "p", horizon: "someday" }),
      item({ id: "c2", parentId: "p", horizon: "today" }),
    ];
    expect(ids("someday", items)).toEqual([
      { id: "p", children: ["c1", "c2"], parent: null },
    ]);
  });

  test("a cross-horizon child also shows on its own tab with a parent breadcrumb", () => {
    const items = [
      item({ id: "p", horizon: "someday" }),
      item({ id: "c2", parentId: "p", horizon: "today" }),
    ];
    expect(ids("today", items)).toEqual([
      { id: "c2", children: [], parent: "p" },
    ]);
  });

  test("a child on the same tab as its parent is NOT duplicated as its own row", () => {
    const items = [
      item({ id: "p", horizon: "today" }),
      item({ id: "c", parentId: "p", horizon: "today" }),
    ];
    // `c` appears nested under `p`, not as a second top-level row.
    expect(ids("today", items)).toEqual([
      { id: "p", children: ["c"], parent: null },
    ]);
  });

  test("a top-level item is absent from tabs other than its own horizon", () => {
    const items = [item({ id: "p", horizon: "week" })];
    expect(ids("today", items)).toEqual([]);
    expect(ids("week", items)).toEqual([
      { id: "p", children: [], parent: null },
    ]);
  });

  test("a child whose parent is missing still surfaces (parent: null)", () => {
    const items = [item({ id: "orphan", parentId: "gone", horizon: "today" })];
    expect(ids("today", items)).toEqual([
      { id: "orphan", children: [], parent: null },
    ]);
  });

  test("keeps top-level rows in array order, sinking detached child rows below", () => {
    const items = [
      item({ id: "a", horizon: "today" }),
      item({ id: "b", parentId: "p", horizon: "today" }),
      item({ id: "p", horizon: "someday" }),
      item({ id: "c", horizon: "today" }),
    ];
    // `b` is a detached cross-horizon child, so it drops to the bottom even
    // though it sits between `a` and `c` in the array.
    expect(boardTree(items, "today").map((n) => n.item.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });
});

describe("moveSubitem", () => {
  // A parent with three children, plus a second project, to prove unrelated
  // rows keep their slots when siblings are reordered.
  const tree = () => [
    item({ id: "p" }),
    item({ id: "p1", parentId: "p" }),
    item({ id: "p2", parentId: "p" }),
    item({ id: "p3", parentId: "p" }),
    item({ id: "q" }),
    item({ id: "q1", parentId: "q" }),
  ];

  test("moves a subitem to just before its target sibling", () => {
    const out = moveSubitem(tree(), "p3", "p1").map((i) => i.id);
    // p3 lands ahead of p1; the parent and the other project are untouched.
    expect(out).toEqual(["p", "p3", "p1", "p2", "q", "q1"]);
  });

  test("moving down lands the dragged item in the target's slot", () => {
    // Removing the dragged item first shifts the target up, so a downward drag
    // settles just after the target — the same splice semantics as moveTopLevel
    // and dnd-kit's vertical reorder.
    const out = moveSubitem(tree(), "p1", "p3").map((i) => i.id);
    expect(out).toEqual(["p", "p2", "p3", "p1", "q", "q1"]);
  });

  test("is a no-op (same array) when the ids aren't same-parent siblings", () => {
    const items = tree();
    // Different parents, a top-level target, and an unknown id all bail out.
    expect(moveSubitem(items, "p1", "q1")).toBe(items);
    expect(moveSubitem(items, "p1", "p")).toBe(items);
    expect(moveSubitem(items, "p1", "p1")).toBe(items);
    expect(moveSubitem(items, "nope", "p1")).toBe(items);
  });
});

describe("sortSubitemsDoneToBottom", () => {
  // One parent with mixed-status children, plus a second project to prove
  // unrelated rows keep their slots.
  const tree = () => [
    item({ id: "p" }),
    item({ id: "p1", parentId: "p", status: "done" }),
    item({ id: "p2", parentId: "p", status: "inbox" }),
    item({ id: "p3", parentId: "p", status: "dropped" }),
    item({ id: "p4", parentId: "p", status: "doing" }),
    item({ id: "q" }),
    item({ id: "q1", parentId: "q", status: "done" }),
  ];

  test("sinks finished siblings into open → done → dropped bands", () => {
    const out = sortSubitemsDoneToBottom(tree(), "p").map((i) => i.id);
    // Open rows keep their relative order (p2 before p4), then done, then
    // dropped; the parent, its slot, and the other project are untouched.
    expect(out).toEqual(["p", "p2", "p4", "p1", "p3", "q", "q1"]);
  });

  test("is a no-op (same array) when siblings are already in band order", () => {
    const items = [
      item({ id: "p" }),
      item({ id: "p1", parentId: "p", status: "inbox" }),
      item({ id: "p2", parentId: "p", status: "done" }),
      item({ id: "p3", parentId: "p", status: "dropped" }),
    ];
    expect(sortSubitemsDoneToBottom(items, "p")).toBe(items);
  });

  test("leaves other parents' siblings in place", () => {
    // Sorting `q` must not disturb `p`'s already-out-of-band children.
    const out = sortSubitemsDoneToBottom(tree(), "q").map((i) => i.id);
    expect(out).toEqual(["p", "p1", "p2", "p3", "p4", "q", "q1"]);
  });
});

describe("sortSubitemsStarredToTop", () => {
  // One parent with mixed starred/plain children, plus a second project to prove
  // unrelated rows keep their slots.
  const tree = () => [
    item({ id: "p" }),
    item({ id: "p1", parentId: "p" }),
    item({ id: "p2", parentId: "p", starred: true }),
    item({ id: "p3", parentId: "p" }),
    item({ id: "p4", parentId: "p", starred: true }),
    item({ id: "q" }),
    item({ id: "q1", parentId: "q", starred: true }),
  ];

  test("raises starred siblings above the rest, stable within each band", () => {
    const out = sortSubitemsStarredToTop(tree(), "p").map((i) => i.id);
    // Starred rows keep their relative order (p2 before p4), then the rest;
    // the parent, its slot, and the other project are untouched.
    expect(out).toEqual(["p", "p2", "p4", "p1", "p3", "q", "q1"]);
  });

  test("is a no-op (same array) when siblings are already in band order", () => {
    const items = [
      item({ id: "p" }),
      item({ id: "p1", parentId: "p", starred: true }),
      item({ id: "p2", parentId: "p" }),
    ];
    expect(sortSubitemsStarredToTop(items, "p")).toBe(items);
  });

  test("leaves other parents' siblings in place", () => {
    // Sorting `q` must not disturb `p`'s already-out-of-band children.
    const out = sortSubitemsStarredToTop(tree(), "q").map((i) => i.id);
    expect(out).toEqual(["p", "p1", "p2", "p3", "p4", "q", "q1"]);
  });
});

describe("parentCandidates", () => {
  test("offers top-level items only, excluding the item itself", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "b" }),
      item({ id: "child", parentId: "a" }),
    ];
    // For a top-level item: every OTHER top-level item, never a child.
    expect(parentCandidates(items, "b").map((c) => c.id)).toEqual(["a"]);
  });

  test("an existing child can re-parent to other top-level items", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "b" }),
      item({ id: "child", parentId: "a" }),
    ];
    // `child`'s current parent `a` stays a candidate (re-parenting is allowed);
    // only top-level items are offered, self excluded.
    expect(parentCandidates(items, "child").map((c) => c.id)).toEqual([
      "a",
      "b",
    ]);
  });

  test("preserves the input order", () => {
    const items = [item({ id: "x" }), item({ id: "y" }), item({ id: "z" })];
    expect(parentCandidates(items, "y").map((c) => c.id)).toEqual(["x", "z"]);
  });
});

describe("sortDoneToBottom", () => {
  const order = (items: TodoItem[]) => items.map((it) => it.id);

  test("sinks done rows below open ones, stable within each group", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "b", status: "done" }),
      item({ id: "c" }),
      item({ id: "d", status: "done" }),
    ];
    expect(order(sortDoneToBottom(items, ["a", "b", "c", "d"]))).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);
  });

  test("keeps each parent's children adjacent", () => {
    const items = [
      item({ id: "a", status: "done" }),
      item({ id: "a1", parentId: "a" }),
      item({ id: "b" }),
    ];
    expect(order(sortDoneToBottom(items, ["a", "b"]))).toEqual([
      "b",
      "a",
      "a1",
    ]);
  });

  test("leaves top-level items outside the visible set in their slots", () => {
    // `x` is on another horizon (not in visibleTopIds): only the visible rows
    // a/b/c are reordered, and they drop back into the slots they occupied.
    const items = [
      item({ id: "a", status: "done" }),
      item({ id: "x", horizon: "week" }),
      item({ id: "b" }),
      item({ id: "c", status: "done" }),
    ];
    expect(order(sortDoneToBottom(items, ["a", "b", "c"]))).toEqual([
      "b",
      "x",
      "a",
      "c",
    ]);
  });

  test("no done rows in view is a no-op", () => {
    const items = [item({ id: "a" }), item({ id: "b" })];
    expect(order(sortDoneToBottom(items, ["a", "b"]))).toEqual(["a", "b"]);
  });

  test("bands as open → done → dropped, stable within each", () => {
    const items = [
      item({ id: "drop1", status: "dropped" }),
      item({ id: "open1" }),
      item({ id: "done1", status: "done" }),
      item({ id: "open2" }),
      item({ id: "drop2", status: "dropped" }),
      item({ id: "done2", status: "done" }),
    ];
    expect(
      order(
        sortDoneToBottom(items, [
          "drop1",
          "open1",
          "done1",
          "open2",
          "drop2",
          "done2",
        ]),
      ),
    ).toEqual(["open1", "open2", "done1", "done2", "drop1", "drop2"]);
  });
});

describe("sortStarredToTop", () => {
  const order = (items: TodoItem[]) => items.map((it) => it.id);

  test("raises starred rows above the rest, stable within each group", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "b", starred: true }),
      item({ id: "c" }),
      item({ id: "d", starred: true }),
    ];
    expect(order(sortStarredToTop(items, ["a", "b", "c", "d"]))).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
  });

  test("keeps each parent's children adjacent", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "a1", parentId: "a" }),
      item({ id: "b", starred: true }),
    ];
    expect(order(sortStarredToTop(items, ["a", "b"]))).toEqual([
      "b",
      "a",
      "a1",
    ]);
  });

  test("leaves top-level items outside the visible set in their slots", () => {
    // `x` is on another horizon (not in visibleTopIds): only the visible rows
    // a/b/c are reordered, and they drop back into the slots they occupied.
    const items = [
      item({ id: "a" }),
      item({ id: "x", horizon: "week" }),
      item({ id: "b", starred: true }),
      item({ id: "c" }),
    ];
    expect(order(sortStarredToTop(items, ["a", "b", "c"]))).toEqual([
      "b",
      "x",
      "a",
      "c",
    ]);
  });

  test("no starred rows in view is a no-op", () => {
    const items = [item({ id: "a" }), item({ id: "b" })];
    expect(order(sortStarredToTop(items, ["a", "b"]))).toEqual(["a", "b"]);
  });
});

describe("applyFilters", () => {
  test("starredOnly keeps only starred items", () => {
    const items = [
      item({ id: "a", starred: true }),
      item({ id: "b", starred: false }),
    ];
    expect(
      applyFilters(items, { starredOnly: true, hideDone: false }).map(
        (it) => it.id,
      ),
    ).toEqual(["a"]);
  });

  test("hideDone drops done items", () => {
    const items = [
      item({ id: "a", status: "doing" }),
      item({ id: "b", status: "done" }),
    ];
    expect(
      applyFilters(items, { starredOnly: false, hideDone: true }).map(
        (it) => it.id,
      ),
    ).toEqual(["a"]);
  });

  test("hideDone also drops a non-done child of a done parent", () => {
    const items = [
      item({ id: "p", status: "done" }),
      item({ id: "c", parentId: "p", status: "doing" }),
      item({ id: "lone", status: "doing" }),
    ];
    const doneIds = terminalItemIds(items);
    expect(
      applyFilters(items, { starredOnly: false, hideDone: true }, doneIds).map(
        (it) => it.id,
      ),
    ).toEqual(["lone"]);
  });

  test("hideDone keeps an open child of a done parent absent from the subset (cross-horizon)", () => {
    // The done parent lives elsewhere; the child is filtered in isolation but
    // `doneIds` (computed from the full set) still marks it for hiding.
    const all = [
      item({ id: "p", horizon: "someday", status: "done" }),
      item({ id: "c", parentId: "p", horizon: "today", status: "doing" }),
    ];
    const doneIds = terminalItemIds(all);
    const todaySubset = [all[1]];
    expect(
      applyFilters(
        todaySubset,
        { starredOnly: false, hideDone: true },
        doneIds,
      ),
    ).toEqual([]);
  });

  test("hideDone drops dropped items and the children of a dropped parent", () => {
    const items = [
      item({ id: "p", status: "dropped" }),
      item({ id: "c", parentId: "p", status: "doing" }),
      item({ id: "lone", status: "doing" }),
    ];
    const doneIds = terminalItemIds(items);
    expect(
      applyFilters(items, { starredOnly: false, hideDone: true }, doneIds).map(
        (it) => it.id,
      ),
    ).toEqual(["lone"]);
  });

  test("both filters off is a passthrough", () => {
    const items = [item({ id: "a", status: "done" }), item({ id: "b" })];
    expect(
      applyFilters(items, { starredOnly: false, hideDone: false }),
    ).toEqual(items);
  });
});

describe("horizonOccupancy", () => {
  test("classifies each horizon as empty / done / open", () => {
    const items = [
      item({ id: "t1", horizon: "today", status: "doing" }),
      item({ id: "t2", horizon: "today", status: "done" }),
      item({ id: "w1", horizon: "week", status: "done" }),
      // someday has no items
    ];
    const occ = horizonOccupancy(items);
    expect(occ.today).toBe("open");
    expect(occ.week).toBe("done");
    expect(occ.someday).toBeUndefined();
  });

  test("flags an unfinished starred item as 'starred', outranking open", () => {
    const items = [
      item({ id: "t1", horizon: "today", status: "doing" }),
      item({ id: "t2", horizon: "today", status: "doing", starred: true }),
    ];
    expect(horizonOccupancy(items).today).toBe("starred");
  });

  test("a done starred item does not flag the horizon", () => {
    const items = [
      item({ id: "w1", horizon: "week", status: "done", starred: true }),
    ];
    expect(horizonOccupancy(items).week).toBe("done");
  });
});
