import { describe, expect, test } from "vitest";
import type { ItemEvent } from "./events";
import { buildTimeline, eventToText, isCuratedEvent } from "./timeline";
import type { Item, LogEntry, Meeting } from "./types";

// Build `at` strings from local-time Date parts so localDayKey() recovers the
// same calendar day regardless of the test runner's timezone.
const at = (h: number, m: number, dayOfMonth = 6): string =>
  new Date(2026, 5, dayOfMonth, h, m).toISOString();

const DAY = new Date(2026, 5, 6, 12, 0); // reference: 2026-06-06, local

let eventSeq = 0;
function makeEvent(over: Partial<ItemEvent> = {}): ItemEvent {
  eventSeq += 1;
  return {
    id: eventSeq,
    itemId: "i1",
    field: "created",
    oldValue: null,
    newValue: null,
    at: at(10, 0),
    ...over,
  };
}

function makeLog(over: Partial<LogEntry> = {}): LogEntry {
  return {
    id: "l1",
    body: "a note",
    createdAt: at(11, 0),
    editedAt: null,
    deletedAt: null,
    ...over,
  };
}

function makeMeeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: "m1",
    title: "Standup",
    done: false,
    completedAt: null,
    wiki: "",
    comments: [],
    createdAt: at(9, 0),
    updatedAt: at(9, 0),
    ...over,
  };
}

function makeItem(over: Partial<Item> = {}): Item {
  return {
    id: "i1",
    title: "Buy milk",
    detail: "",
    wiki: "",
    comments: [],
    status: "inbox",
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    starred: false,
    size: "M",
    tags: [],
    parentId: null,
    createdAt: at(9, 0),
    updatedAt: at(9, 0),
    ...over,
  };
}

describe("isCuratedEvent", () => {
  test("created / deleted always surface", () => {
    expect(isCuratedEvent(makeEvent({ field: "created" }))).toBe(true);
    expect(isCuratedEvent(makeEvent({ field: "deleted" }))).toBe(true);
  });
  test("status surfaces only when → done", () => {
    expect(
      isCuratedEvent(makeEvent({ field: "status", newValue: "done" })),
    ).toBe(true);
    expect(
      isCuratedEvent(makeEvent({ field: "status", newValue: "ongoing" })),
    ).toBe(false);
  });
  test("horizon surfaces only when → archived", () => {
    expect(
      isCuratedEvent(makeEvent({ field: "horizon", newValue: "archived" })),
    ).toBe(true);
    expect(
      isCuratedEvent(makeEvent({ field: "horizon", newValue: "week" })),
    ).toBe(false);
  });
  test("status / horizon outside the milestone values never surface", () => {
    expect(
      isCuratedEvent(makeEvent({ field: "status", newValue: "waiting" })),
    ).toBe(false);
    expect(
      isCuratedEvent(makeEvent({ field: "horizon", newValue: "someday" })),
    ).toBe(false);
  });
});

describe("eventToText", () => {
  test("renders each curated line", () => {
    expect(eventToText(makeEvent({ field: "created" }), "Buy milk")).toBe(
      "Created 'Buy milk'",
    );
    expect(
      eventToText(makeEvent({ field: "status", newValue: "done" }), "Buy milk"),
    ).toBe("Marked 'Buy milk' as Done");
    expect(
      eventToText(
        makeEvent({ field: "horizon", newValue: "archived" }),
        "Buy milk",
      ),
    ).toBe("Archived 'Buy milk'");
    expect(eventToText(makeEvent({ field: "deleted" }), "Buy milk")).toBe(
      "Deleted 'Buy milk'",
    );
  });
});

describe("buildTimeline", () => {
  test("only curated events surface as system messages", () => {
    const events = [
      makeEvent({ field: "created", at: at(10, 0) }),
      makeEvent({ field: "status", newValue: "waiting", at: at(10, 5) }), // not curated
      makeEvent({ field: "status", newValue: "done", at: at(10, 10) }),
    ];
    const tl = buildTimeline([], events, [makeItem()], { day: DAY });
    expect(tl).toHaveLength(2);
    expect(tl.map((e) => e.kind)).toEqual(["event", "event"]);
  });

  test("interleaves a log and a curated event in time order", () => {
    const events = [makeEvent({ field: "created", at: at(10, 0) })];
    const logs = [makeLog({ createdAt: at(9, 0) })];
    const tl = buildTimeline(logs, events, [makeItem()], { day: DAY });
    expect(tl.map((e) => e.kind)).toEqual(["log", "event"]);
    expect(tl[0].at < tl[1].at).toBe(true);
  });

  test("ascending order; ties broken by event id", () => {
    const events = [
      makeEvent({ id: 50, field: "deleted", at: at(12, 0) }),
      makeEvent({ id: 10, field: "created", at: at(12, 0) }),
    ];
    const tl = buildTimeline([], events, [makeItem()], { day: DAY });
    expect(tl.map((e) => (e.kind === "event" ? e.event.id : -1))).toEqual([
      10, 50,
    ]);
  });

  test("day filter excludes yesterday's events", () => {
    const events = [
      makeEvent({ field: "created", at: at(10, 0, 5) }), // yesterday
      makeEvent({ field: "created", at: at(10, 0, 6) }), // today
    ];
    const tl = buildTimeline([], events, [makeItem()], { day: DAY });
    expect(tl).toHaveLength(1);
    expect(tl[0].at).toBe(at(10, 0, 6));
  });

  test("resolves a deleted item's title from the event itself", () => {
    // The item is gone from `items`, but the `deleted` event carries its title
    // in `oldValue` (events.ts), so the lookup is self-contained.
    const events = [
      makeEvent({
        field: "deleted",
        oldValue: "Renamed",
        newValue: null,
        at: at(10, 0),
      }),
    ];
    const tl = buildTimeline([], events, [], { day: DAY });
    const deleted = tl.find((e) => e.kind === "event");
    expect(deleted && deleted.kind === "event" && deleted.text).toBe(
      "Deleted 'Renamed'",
    );
  });

  test("falls back to the id when no title is known", () => {
    const events = [
      makeEvent({ field: "deleted", itemId: "ghost", at: at(10, 0) }),
    ];
    const tl = buildTimeline([], events, [], { day: DAY });
    expect(tl[0].kind === "event" && tl[0].text).toBe("Deleted 'ghost'");
  });

  test("a completed meeting surfaces as a meeting-event, an open one does not", () => {
    const meetings = [
      makeMeeting({
        id: "m1",
        title: "Standup",
        done: true,
        completedAt: at(10, 0),
      }),
      makeMeeting({
        id: "m2",
        title: "Open one",
        done: false,
        completedAt: null,
      }),
    ];
    const tl = buildTimeline([], [], [], { day: DAY, meetings });
    expect(tl).toHaveLength(1);
    const sys = tl[0];
    expect(sys.kind).toBe("meeting-event");
    if (sys.kind === "meeting-event") {
      expect(sys.meetingId).toBe("m1");
      expect(sys.text).toBe("Completed meeting 'Standup'");
    }
  });

  test("orders item events before meeting events before logs on an equal timestamp", () => {
    const tl = buildTimeline(
      [makeLog({ createdAt: at(10, 0) })],
      [makeEvent({ field: "created", at: at(10, 0) })],
      [makeItem()],
      {
        day: DAY,
        meetings: [
          makeMeeting({ id: "m1", done: true, completedAt: at(10, 0) }),
        ],
      },
    );
    expect(tl.map((e) => e.kind)).toEqual(["event", "meeting-event", "log"]);
  });
});
