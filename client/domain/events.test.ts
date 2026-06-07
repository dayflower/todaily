import { describe, expect, test } from "vitest";
import { curatedEvents } from "./events";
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
    waitingSince: null,
    starred: false,
    size: "M",
    tags: ["work"],
    parentId: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

describe("curatedEvents", () => {
  test("created → single created event carrying the title", () => {
    const events = curatedEvents(null, makeItem(), AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      itemId: "i1",
      field: "created",
      oldValue: null,
      newValue: "Title",
      at: AT,
    });
  });

  test("deleted → single deleted event carrying the title", () => {
    const events = curatedEvents(makeItem(), null, AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      field: "deleted",
      oldValue: "Title",
      newValue: null,
    });
  });

  test("no milestone change → no events", () => {
    expect(curatedEvents(makeItem(), makeItem(), AT)).toEqual([]);
  });

  test("non-milestone field edits produce no events", () => {
    const prev = makeItem();
    const next = makeItem({
      title: "Renamed",
      detail: "changed",
      starred: true,
      size: "L",
      tags: ["work", "design"],
      parentId: "p1",
      wiki: "changed",
      comments: [{ id: "c1", body: "x", createdAt: AT }],
      updatedAt: "2026-06-07T00:00:00+09:00",
    });
    expect(curatedEvents(prev, next, AT)).toEqual([]);
  });

  test("status → done emits a single status milestone", () => {
    const events = curatedEvents(makeItem(), makeItem({ status: "done" }), AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      field: "status",
      oldValue: "inbox",
      newValue: "done",
    });
  });

  test("status change other than → done emits nothing", () => {
    expect(
      curatedEvents(makeItem(), makeItem({ status: "ongoing" }), AT),
    ).toEqual([]);
  });

  test("already-done item leaving done emits nothing", () => {
    const prev = makeItem({ status: "done" });
    expect(curatedEvents(prev, makeItem({ status: "inbox" }), AT)).toEqual([]);
  });

  test("horizon → archived emits a single horizon milestone", () => {
    const events = curatedEvents(
      makeItem(),
      makeItem({ horizon: "archived" }),
      AT,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      field: "horizon",
      oldValue: "today",
      newValue: "archived",
    });
  });

  test("horizon change other than → archived emits nothing", () => {
    expect(
      curatedEvents(makeItem(), makeItem({ horizon: "week" }), AT),
    ).toEqual([]);
  });

  test("done + archived in one update emits both milestones", () => {
    const events = curatedEvents(
      makeItem(),
      makeItem({ status: "done", horizon: "archived" }),
      AT,
    );
    expect(events.map((e) => e.field).sort()).toEqual(["horizon", "status"]);
  });

  test("ids are monotonic across calls", () => {
    const a = curatedEvents(null, makeItem(), AT)[0];
    const b = curatedEvents(null, makeItem(), AT)[0];
    expect(b.id).toBeGreaterThan(a.id);
  });
});
