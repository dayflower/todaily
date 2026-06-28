import { describe, expect, it } from "vitest";
import {
  findKanbanPos,
  flattenCommentOrder,
  flattenListOrder,
  flattenThreadOrder,
  flattenTimelineOrder,
  kanbanMove,
  nextCursor,
  resolveCursor,
} from "./navigation";
import type { BoardNode } from "./selectors";
import type { CommentEntry, LogEntry, TodoItem } from "./types";

// A minimal TodoItem stub — the navigation helpers only ever read `id`.
function item(id: string): TodoItem {
  return {
    id,
    title: id,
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

function reply(id: string): CommentEntry {
  return { id, body: id, createdAt: "" };
}

function note(id: string, replyIds: string[] = []): LogEntry {
  return {
    kind: "activity",
    id,
    createdAt: "",
    body: id,
    editedAt: null,
    deletedAt: null,
    replies: replyIds.map(reply),
  };
}

function systemLine(id: string): LogEntry {
  return {
    kind: "system",
    id,
    createdAt: "",
    type: "item.created",
    message: id,
    link: null,
    subjectTitle: null,
  };
}

describe("flattenTimelineOrder", () => {
  it("follows each note with its reply ids so every reply is its own stop", () => {
    const entries = [note("a", ["a1", "a2"]), note("b"), note("c", ["c1"])];
    expect(flattenTimelineOrder(entries)).toEqual([
      "a",
      "a1",
      "a2",
      "b",
      "c",
      "c1",
    ]);
  });

  it("includes system lines (which never carry replies) as their own stop", () => {
    const entries = [note("a", ["a1"]), systemLine("s"), note("b")];
    expect(flattenTimelineOrder(entries)).toEqual(["a", "a1", "s", "b"]);
  });
});

function comment(id: string, replyIds: string[] = []): CommentEntry {
  return { id, body: id, createdAt: "", replies: replyIds.map(reply) };
}

describe("flattenCommentOrder", () => {
  it("follows each comment with its reply ids so every reply is its own stop", () => {
    const comments = [
      comment("a", ["a1", "a2"]),
      comment("b"),
      comment("c", ["c1"]),
    ];
    expect(flattenCommentOrder(comments)).toEqual([
      "a",
      "a1",
      "a2",
      "b",
      "c",
      "c1",
    ]);
  });

  it("treats a comment with no replies field as its own single stop", () => {
    const comments: CommentEntry[] = [{ id: "a", body: "a", createdAt: "" }];
    expect(flattenCommentOrder(comments)).toEqual(["a"]);
  });

  it("includes interleaved system milestones (no replies) as their own stop", () => {
    const entries = [
      comment("a", ["a1"]),
      { kind: "system" as const, id: "s", createdAt: "", message: "s" },
      comment("b"),
    ];
    expect(flattenCommentOrder(entries)).toEqual(["a", "a1", "s", "b"]);
  });
});

describe("flattenThreadOrder", () => {
  it("follows each item with the replies its accessor returns", () => {
    const items = [{ id: "a" }, { id: "b" }];
    const replies: Record<string, { id: string }[]> = {
      a: [{ id: "a1" }, { id: "a2" }],
      b: [],
    };
    expect(flattenThreadOrder(items, (it) => replies[it.id])).toEqual([
      "a",
      "a1",
      "a2",
      "b",
    ]);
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

describe("findKanbanPos", () => {
  const grid = [["a", "b"], [], ["c"]];

  it("locates a card by column / row", () => {
    expect(findKanbanPos(grid, "a")).toEqual({ col: 0, row: 0 });
    expect(findKanbanPos(grid, "b")).toEqual({ col: 0, row: 1 });
    expect(findKanbanPos(grid, "c")).toEqual({ col: 2, row: 0 });
  });

  it("returns null for an absent / null id", () => {
    expect(findKanbanPos(grid, "z")).toBeNull();
    expect(findKanbanPos(grid, null)).toBeNull();
  });
});

describe("kanbanMove", () => {
  // cols: 0=[a,b,c] 1=[d] 2=[] 3=[e,f]
  const grid = [["a", "b", "c"], ["d"], [], ["e", "f"]];

  it("moves down / up within a column, clamping at the ends", () => {
    expect(kanbanMove(grid, "a", "down", 0)).toEqual({ id: "b", row: 1 });
    expect(kanbanMove(grid, "c", "down", 2)).toEqual({ id: "c", row: 2 });
    expect(kanbanMove(grid, "b", "up", 1)).toEqual({ id: "a", row: 0 });
    expect(kanbanMove(grid, "a", "up", 0)).toEqual({ id: "a", row: 0 });
  });

  it("moves right / left, skipping empty columns and keeping the row memory", () => {
    // From d (col 1, single row): right skips the empty col 2 → col 3, clamped to row 0.
    expect(kanbanMove(grid, "d", "right", 0)).toEqual({ id: "e", row: 0 });
    // From e (col 3 row 0): left skips col 2 → col 1 (only row 0).
    expect(kanbanMove(grid, "e", "left", 0)).toEqual({ id: "d", row: 0 });
  });

  it("clamps the remembered row into a shorter column without forgetting it", () => {
    // c is col 0 row 2; right lands on d (col 1, single row) but remembers row 2.
    expect(kanbanMove(grid, "c", "right", 2)).toEqual({ id: "d", row: 2 });
  });

  it("does not move past the edge columns", () => {
    expect(kanbanMove(grid, "a", "left", 0)).toEqual({ id: "a", row: 0 });
    expect(kanbanMove(grid, "e", "right", 0)).toEqual({ id: "e", row: 0 });
  });

  it("lands on the first card with no / unknown cursor", () => {
    expect(kanbanMove(grid, null, "down", 0)).toEqual({ id: "a", row: 0 });
    expect(kanbanMove(grid, "gone", "up", 3)).toEqual({ id: "a", row: 0 });
  });

  it("returns a null cursor when every column is empty", () => {
    expect(kanbanMove([[], []], null, "down", 0)).toEqual({ id: null, row: 0 });
  });
});
