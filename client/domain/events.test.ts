import { describe, expect, test } from "bun:test";
import { diffItem } from "./events";
import type { Item } from "./types";

const AT = "2026-06-06T12:00:00+09:00";

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: "i1",
    title: "Title",
    detail: "Detail",
    wiki: "",
    comments: [],
    status: "inbox",
    horizon: "today",
    archivedAt: null,
    starred: false,
    size: "M",
    tags: ["work"],
    parentId: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

describe("diffItem", () => {
  test("created → single created event", () => {
    const events = diffItem(null, makeItem(), AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      itemId: "i1",
      field: "created",
      oldValue: null,
      newValue: null,
      at: AT,
    });
  });

  test("deleted → single deleted event", () => {
    const events = diffItem(makeItem(), null, AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      field: "deleted",
      oldValue: null,
      newValue: null,
    });
  });

  test("no change → no events", () => {
    expect(diffItem(makeItem(), makeItem(), AT)).toEqual([]);
  });

  test("ignores wiki / comments / timestamps", () => {
    const prev = makeItem();
    const next = makeItem({
      wiki: "changed",
      comments: [{ id: "c1", body: "x", createdAt: AT }],
      updatedAt: "2026-06-07T00:00:00+09:00",
    });
    expect(diffItem(prev, next, AT)).toEqual([]);
  });

  describe("scalar field changes", () => {
    const cases: Array<[string, Partial<Item>, string | null, string | null]> =
      [
        ["title", { title: "New" }, "Title", "New"],
        ["detail", { detail: "New" }, "Detail", "New"],
        ["status", { status: "done" }, "inbox", "done"],
        ["horizon", { horizon: "archived" }, "today", "archived"],
        ["starred", { starred: true }, "false", "true"],
        ["size", { size: "L" }, "M", "L"],
        ["size", { size: null }, "M", null],
        ["parentId", { parentId: "p1" }, null, "p1"],
      ];
    for (const [field, patch, oldValue, newValue] of cases) {
      test(`${field} → one event ${oldValue} → ${newValue}`, () => {
        const events = diffItem(makeItem(), makeItem(patch), AT);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ field, oldValue, newValue });
      });
    }
  });

  test("tag added / removed → granular events", () => {
    const prev = makeItem({ tags: ["work", "review"] });
    const next = makeItem({ tags: ["work", "design"] });
    const events = diffItem(prev, next, AT);
    expect(events).toContainEqual(
      expect.objectContaining({
        field: "tag_added",
        oldValue: null,
        newValue: "design",
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        field: "tag_removed",
        oldValue: "review",
        newValue: null,
      }),
    );
    expect(events).toHaveLength(2);
  });

  test("multiple field changes → one event each", () => {
    const events = diffItem(
      makeItem(),
      makeItem({
        title: "New",
        status: "active",
        starred: true,
        tags: ["work", "new"],
      }),
      AT,
    );
    expect(events.map((e) => e.field as string).sort()).toEqual(
      ["starred", "status", "tag_added", "title"].sort(),
    );
  });

  test("ids are monotonic across calls", () => {
    const a = diffItem(null, makeItem(), AT)[0];
    const b = diffItem(null, makeItem(), AT)[0];
    expect(b.id).toBeGreaterThan(a.id);
  });
});
