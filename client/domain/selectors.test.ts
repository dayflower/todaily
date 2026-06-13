import { describe, expect, test } from "vitest";
import { boardTree, horizonOccupancy } from "./selectors";
import type { Horizon, TaskItem } from "./types";

function item(over: Partial<TaskItem> & { id: string }): TaskItem {
  return {
    title: over.id,
    description: "",
    notes: "",
    comments: [],
    status: "inbox",
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    starred: false,
    size: null,
    tags: [],
    parentId: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

const ids = (h: Horizon, items: TaskItem[]) =>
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

  test("preserves array order across mixed top-level and detached rows", () => {
    const items = [
      item({ id: "a", horizon: "today" }),
      item({ id: "b", parentId: "p", horizon: "today" }),
      item({ id: "p", horizon: "someday" }),
      item({ id: "c", horizon: "today" }),
    ];
    expect(boardTree(items, "today").map((n) => n.item.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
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
