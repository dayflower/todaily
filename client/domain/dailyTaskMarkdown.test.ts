import { describe, expect, test } from "vitest";
import { dailyTaskHasContent } from "./dailyTaskMarkdown";
import type { DailyTask } from "./types";

const dailyTask = (over: Partial<DailyTask> = {}): DailyTask => ({
  id: "m1",
  title: "Standup",
  done: false,
  completedAt: null,
  notes: "",
  starred: false,
  tags: [],
  logs: [],
  createdAt: "2026-06-08T09:00:00.000Z",
  updatedAt: "2026-06-08T09:30:00.000Z",
  ...over,
});

describe("dailyTaskHasContent", () => {
  test("a bare task (no notes, no comments) has no content", () => {
    expect(dailyTaskHasContent(dailyTask())).toBe(false);
  });

  test("done / tags / starred alone do not count as content", () => {
    expect(
      dailyTaskHasContent(
        dailyTask({ done: true, starred: true, tags: ["work"] }),
      ),
    ).toBe(false);
  });

  test("a system milestone alone does not count as content", () => {
    expect(
      dailyTaskHasContent(
        dailyTask({
          logs: [
            {
              kind: "system",
              id: "s1",
              createdAt: "2026-06-08T09:05:00.000Z",
              message: "Completed daily task 'Standup'",
            },
          ],
        }),
      ),
    ).toBe(false);
  });

  test("a non-blank notes body counts as content", () => {
    expect(
      dailyTaskHasContent(dailyTask({ notes: "Discussed release." })),
    ).toBe(true);
  });

  test("a human comment counts as content", () => {
    expect(
      dailyTaskHasContent(
        dailyTask({
          logs: [
            {
              id: "c1",
              body: "Follow up with Bob",
              createdAt: "2026-06-08T09:10:00.000Z",
            },
          ],
        }),
      ),
    ).toBe(true);
  });
});
