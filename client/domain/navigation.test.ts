import { describe, expect, it } from "vitest";
import { flattenListOrder, nextCursor, resolveCursor } from "./navigation";
import type { BoardNode } from "./selectors";
import type { Item } from "./types";

// A minimal Item stub — the navigation helpers only ever read `id`.
function item(id: string): Item {
  return {
    id,
    title: id,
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
    createdAt: "",
    updatedAt: "",
  };
}

function topNode(id: string, childIds: string[] = []): BoardNode {
  return { item: item(id), children: childIds.map(item), parent: null };
}

function detachedNode(id: string, parentId: string): BoardNode {
  return { item: item(id), children: [], parent: item(parentId) };
}

describe("flattenListOrder", () => {
  it("lists top-level rows in order, children only when expanded", () => {
    const nodes = [topNode("a", ["a1", "a2"]), topNode("b", ["b1"])];
    expect(flattenListOrder(nodes, new Set())).toEqual(["a", "b"]);
    expect(flattenListOrder(nodes, new Set(["a"]))).toEqual([
      "a",
      "a1",
      "a2",
      "b",
    ]);
    expect(flattenListOrder(nodes, new Set(["a", "b"]))).toEqual([
      "a",
      "a1",
      "a2",
      "b",
      "b1",
    ]);
  });

  it("includes detached cross-horizon child rows as their own entries", () => {
    const nodes = [topNode("a"), detachedNode("c", "p")];
    expect(flattenListOrder(nodes, new Set(["c"]))).toEqual(["a", "c"]);
  });

  it("ignores expansion of a node with no children (description-only)", () => {
    const nodes = [topNode("a")];
    expect(flattenListOrder(nodes, new Set(["a"]))).toEqual(["a"]);
  });
});

describe("nextCursor", () => {
  const order = ["a", "b", "c"];

  it("moves next / prev", () => {
    expect(nextCursor(order, "a", 1)).toBe("b");
    expect(nextCursor(order, "b", -1)).toBe("a");
  });

  it("clamps at the ends (no wrap)", () => {
    expect(nextCursor(order, "c", 1)).toBe("c");
    expect(nextCursor(order, "a", -1)).toBe("a");
  });

  it("starts at the first / last when there is no cursor", () => {
    expect(nextCursor(order, null, 1)).toBe("a");
    expect(nextCursor(order, null, -1)).toBe("c");
  });

  it("starts at an end when the cursor is no longer in the list", () => {
    expect(nextCursor(order, "gone", 1)).toBe("a");
    expect(nextCursor(order, "gone", -1)).toBe("c");
  });

  it("returns null for an empty list", () => {
    expect(nextCursor([], "a", 1)).toBeNull();
    expect(nextCursor([], null, 1)).toBeNull();
  });
});

describe("resolveCursor", () => {
  it("keeps the cursor when it still exists", () => {
    expect(resolveCursor(["a", "b", "c"], ["a", "b", "c"], "b")).toBe("b");
  });

  it("falls back to the row now in the old slot after a delete", () => {
    // Deleted "b" → the row that shifts up into slot 1 is "c".
    expect(resolveCursor(["a", "c", "d"], ["a", "b", "c", "d"], "b")).toBe("c");
  });

  it("falls back to the new last row when the old slot is past the end", () => {
    // Deleted the last row "d" → clamp to the new last row "c".
    expect(resolveCursor(["a", "b", "c"], ["a", "b", "c", "d"], "d")).toBe("c");
  });

  it("returns null when the list is now empty", () => {
    expect(resolveCursor([], ["a"], "a")).toBeNull();
  });

  it("passes through a null cursor", () => {
    expect(resolveCursor(["a"], [], null)).toBeNull();
  });

  it("lands on the first row when the old position is unknown", () => {
    expect(resolveCursor(["a", "b"], ["x", "y"], "z")).toBe("a");
  });
});
