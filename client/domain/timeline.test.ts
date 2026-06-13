import { describe, expect, test } from "vitest";
import { buildTimeline } from "./timeline";
import type { ActivityLogEntry, LogEntry, SystemLogEntry } from "./types";

// Build `at` strings from local-time Date parts so they remain deterministic
// regardless of the test runner's timezone.
const at = (h: number, m: number, dayOfMonth = 6): string =>
  new Date(2026, 5, dayOfMonth, h, m).toISOString();

function userLog(over: Partial<ActivityLogEntry> = {}): ActivityLogEntry {
  return {
    kind: "activity",
    id: "l1",
    body: "a note",
    createdAt: at(11, 0),
    editedAt: null,
    deletedAt: null,
    replies: [],
    ...over,
  };
}

function systemLog(over: Partial<SystemLogEntry> = {}): SystemLogEntry {
  return {
    kind: "system",
    id: "s1",
    createdAt: at(10, 0),
    type: "item.created",
    message: "Created 'Buy milk'",
    link: { kind: "item", id: "i1" },
    subjectTitle: "Buy milk",
    ...over,
  };
}

describe("buildTimeline", () => {
  test("interleaves a user note and a system entry in time order", () => {
    const logs: LogEntry[] = [
      systemLog({ id: "s1", createdAt: at(10, 0) }),
      userLog({ id: "l1", createdAt: at(9, 0) }),
    ];
    const tl = buildTimeline(logs);
    expect(tl.map((e) => e.kind)).toEqual(["activity", "system"]);
    expect(tl[0].createdAt < tl[1].createdAt).toBe(true);
  });

  test("ascending order; ties keep insertion order (stable)", () => {
    const logs: LogEntry[] = [
      systemLog({ id: "a", type: "item.deleted", createdAt: at(12, 0) }),
      systemLog({ id: "b", type: "item.created", createdAt: at(12, 0) }),
    ];
    const tl = buildTimeline(logs);
    expect(tl.map((e) => e.id)).toEqual(["a", "b"]);
  });

  test("keeps all entries regardless of day (no calendar-day filter)", () => {
    // A session crossing midnight: yesterday's entry must survive (PLAN-WORKDAY
    // §2 — the blob holds exactly one session, so there is nothing to filter).
    const logs: LogEntry[] = [
      systemLog({ id: "y", createdAt: at(23, 30, 9) }), // 6/9 23:30
      systemLog({ id: "t", createdAt: at(1, 0, 10) }), // 6/10 01:00
    ];
    const tl = buildTimeline(logs);
    expect(tl.map((e) => e.id)).toEqual(["y", "t"]);
  });

  test("user and system lines coexist in the same array", () => {
    const logs: LogEntry[] = [
      userLog({ id: "l1", createdAt: at(9, 0) }),
      systemLog({ id: "s1", createdAt: at(10, 0) }),
      userLog({ id: "l2", createdAt: at(11, 0) }),
      systemLog({
        id: "s2",
        type: "meeting.done",
        message: "Completed meeting 'Standup'",
        link: { kind: "meeting", id: "m1" },
        subjectTitle: "Standup",
        createdAt: at(12, 0),
      }),
    ];
    const tl = buildTimeline(logs);
    expect(tl.map((e) => e.id)).toEqual(["l1", "s1", "l2", "s2"]);
  });

  test("does not mutate the input array", () => {
    const logs: LogEntry[] = [
      systemLog({ id: "s1", createdAt: at(10, 0) }),
      userLog({ id: "l1", createdAt: at(9, 0) }),
    ];
    buildTimeline(logs);
    expect(logs.map((e) => e.id)).toEqual(["s1", "l1"]);
  });
});
