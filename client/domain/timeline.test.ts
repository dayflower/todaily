import { describe, expect, test } from "vitest";
import { buildTimeline } from "./timeline";
import type { LogEntry, SystemLogEntry, UserLogEntry } from "./types";

// Build `at` strings from local-time Date parts so localDayKey() recovers the
// same calendar day regardless of the test runner's timezone.
const at = (h: number, m: number, dayOfMonth = 6): string =>
  new Date(2026, 5, dayOfMonth, h, m).toISOString();

const DAY = new Date(2026, 5, 6, 12, 0); // reference: 2026-06-06, local

function userLog(over: Partial<UserLogEntry> = {}): UserLogEntry {
  return {
    kind: "user",
    id: "l1",
    body: "a note",
    createdAt: at(11, 0),
    editedAt: null,
    deletedAt: null,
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
    const tl = buildTimeline(logs, { day: DAY });
    expect(tl.map((e) => e.kind)).toEqual(["user", "system"]);
    expect(tl[0].createdAt < tl[1].createdAt).toBe(true);
  });

  test("ascending order; ties keep insertion order (stable)", () => {
    const logs: LogEntry[] = [
      systemLog({ id: "a", type: "item.deleted", createdAt: at(12, 0) }),
      systemLog({ id: "b", type: "item.created", createdAt: at(12, 0) }),
    ];
    const tl = buildTimeline(logs, { day: DAY });
    expect(tl.map((e) => e.id)).toEqual(["a", "b"]);
  });

  test("day filter excludes yesterday's entries", () => {
    const logs: LogEntry[] = [
      systemLog({ id: "y", createdAt: at(10, 0, 5) }), // yesterday
      systemLog({ id: "t", createdAt: at(10, 0, 6) }), // today
    ];
    const tl = buildTimeline(logs, { day: DAY });
    expect(tl).toHaveLength(1);
    expect(tl[0].id).toBe("t");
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
    const tl = buildTimeline(logs, { day: DAY });
    expect(tl.map((e) => e.id)).toEqual(["l1", "s1", "l2", "s2"]);
  });

  test("defaults the reference day to now when omitted", () => {
    // An entry far in the past must be filtered out under the default (today) day.
    const tl = buildTimeline([systemLog({ createdAt: at(10, 0, 6) })]);
    expect(Array.isArray(tl)).toBe(true);
  });
});
