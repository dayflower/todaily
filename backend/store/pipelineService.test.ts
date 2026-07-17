import { describe, expect, test } from "vitest";
import type { LogEntry, TodoItem } from "../../client/domain/types";
import { localDayKey } from "../../client/domain/util";
import { computeEodStats, selectArchiveTargets } from "./pipelineService";

// Unit tests for the pure EOD helpers (the IO orchestration around them is
// covered by service.endOfDay.test.ts).

const item = (over: Partial<TodoItem> = {}): TodoItem => ({
  id: "i1",
  title: "Task",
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
  createdAt: "2026-07-10T09:00:00+09:00",
  updatedAt: "2026-07-17T09:00:00+09:00",
  ...over,
});

const TODAY = "2026-07-17T12:00:00+09:00";
const todayKey = localDayKey(new Date(TODAY));

const dailyTask = (over: Record<string, unknown> = {}) =>
  ({
    id: "m1",
    title: "Daily",
    notes: "",
    logs: [],
    done: false,
    starred: false,
    tags: [],
    completedAt: null,
    createdAt: TODAY,
    updatedAt: TODAY,
    ...over,
    // biome-ignore lint/suspicious/noExplicitAny: minimal test double
  }) as any;

describe("computeEodStats", () => {
  test("counts items and daily tasks completed today, not other days", () => {
    const stats = computeEodStats(
      {
        items: [
          item({ id: "a", status: "done", completedAt: TODAY }),
          item({
            id: "b",
            status: "done",
            completedAt: "2026-07-16T12:00:00+09:00",
          }),
          item({ id: "c" }),
        ],
        dailyTasks: [
          dailyTask({ id: "m1", done: true, completedAt: TODAY }),
          dailyTask({ id: "m2" }),
        ],
        logs: [],
      },
      todayKey,
    );
    expect(stats.doneTaskCount).toBe(1);
    expect(stats.doneDailyTaskCount).toBe(1);
    expect(stats.createdWikiTitles).toEqual([]);
    expect(stats.longestDone).toEqual({ title: "Task", days: 7 });
  });

  test("longestDone picks the max completedAt−createdAt in whole days", () => {
    const stats = computeEodStats(
      {
        items: [
          item({
            id: "young",
            title: "Young",
            completedAt: TODAY,
            createdAt: "2026-07-16T09:00:00+09:00",
          }),
          item({
            id: "old",
            title: "Old",
            completedAt: TODAY,
            createdAt: "2026-06-01T09:00:00+09:00",
          }),
        ],
        dailyTasks: [],
        logs: [],
      },
      todayKey,
    );
    expect(stats.longestDone?.title).toBe("Old");
    expect(stats.longestDone?.days).toBe(46);
  });

  test("dedupes wiki.created titles and drops title-less entries", () => {
    const wiki = (subjectTitle: string | undefined, id: string): LogEntry =>
      ({
        kind: "system",
        id,
        type: "wiki.created",
        message: "Created wiki page",
        subjectTitle,
        createdAt: TODAY,
        // biome-ignore lint/suspicious/noExplicitAny: minimal test double
      }) as any;
    const stats = computeEodStats(
      {
        items: [],
        dailyTasks: [],
        logs: [wiki("Notes", "e1"), wiki("Notes", "e2"), wiki(undefined, "e3")],
      },
      todayKey,
    );
    expect(stats.createdWikiTitles).toEqual(["Notes"]);
  });
});

describe("selectArchiveTargets", () => {
  test("archives terminal top-level items, cascading to their children", () => {
    const items = [
      item({ id: "p", status: "done" }),
      item({ id: "c1", parentId: "p", status: "inbox" }),
      item({ id: "other", status: "doing" }),
    ];
    expect(selectArchiveTargets(items).map((it) => it.id)).toEqual(["p", "c1"]);
  });

  test("dropped counts as terminal; a terminal child alone is never archived", () => {
    const items = [
      item({ id: "p", status: "doing" }),
      item({ id: "c1", parentId: "p", status: "done" }),
      item({ id: "d", status: "dropped" }),
    ];
    expect(selectArchiveTargets(items).map((it) => it.id)).toEqual(["d"]);
  });

  test("already-archived items are excluded", () => {
    const items = [
      item({ id: "a", status: "done", horizon: "archived" }),
      item({ id: "b", status: "done" }),
    ];
    expect(selectArchiveTargets(items).map((it) => it.id)).toEqual(["b"]);
  });
});
