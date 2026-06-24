import { describe, expect, test } from "vitest";
import { serializeDailyTask } from "./dailyTaskMarkdown";
import type { DailyTask } from "./types";

const dailyTask = (over: Partial<DailyTask> = {}): DailyTask => ({
  id: "m1",
  title: "Standup",
  done: false,
  completedAt: null,
  notes: "Discussed the release.",
  starred: false,
  tags: [],
  logs: [],
  createdAt: "2026-06-08T09:00:00.000Z",
  updatedAt: "2026-06-08T09:30:00.000Z",
  ...over,
});

describe("serializeDailyTask", () => {
  test("emits frontmatter, a Notes section, and a Comments section", () => {
    const md = serializeDailyTask(dailyTask());
    expect(md).toContain("id: m1");
    expect(md).toContain("title: Standup");
    expect(md).toContain("done: false");
    expect(md).toContain("completedAt: null");
    expect(md).toContain("starred: false");
    expect(md).toContain("createdAt: 2026-06-08T09:00:00.000Z");
    expect(md).toContain("updatedAt: 2026-06-08T09:30:00.000Z");
    expect(md).toContain("## Notes");
    expect(md).toContain("Discussed the release.");
    expect(md).toContain("## Comments");
  });

  test("emits tags inline, quoting ones that would break the [a, b] grammar", () => {
    const md = serializeDailyTask(dailyTask({ tags: ["work", "q3 plan"] }));
    expect(md).toContain('tags: [work, "q3 plan"]');
  });

  test("quotes a title that would break the key: value grammar", () => {
    const md = serializeDailyTask(dailyTask({ title: "Q3: planning" }));
    expect(md).toContain('title: "Q3: planning"');
  });

  test("renders comments as time-stamped bullets, multi-line indented", () => {
    const md = serializeDailyTask(
      dailyTask({
        logs: [
          {
            id: "c1",
            body: "line one\nline two",
            createdAt: "2026-06-08T09:10:00.000Z",
          },
        ],
      }),
    );
    expect(md).toContain("- 2026-06-08T09:10:00.000Z line one");
    expect(md).toContain("\n  line two");
  });

  test("renders a system entry with the ℹ️ marker", () => {
    const md = serializeDailyTask(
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
    );
    expect(md).toContain(
      "- 2026-06-08T09:05:00.000Z ℹ️ Completed daily task 'Standup'",
    );
  });
});
