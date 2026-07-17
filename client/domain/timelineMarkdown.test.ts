import { describe, expect, test } from "vitest";
import { timelineEntryToMarkdown } from "./timelineMarkdown";
import type { ActivityLogEntry, SystemLogEntry } from "./types";

// 2026-01-02T14:30:00Z rendered as local HH:MM depends on the test machine's TZ,
// so assert against the same `timeOfDay` formatting the codec uses rather than a
// hard-coded clock — the ⭐ placement is what matters here.
function localTime(iso: string): string {
  const d = new Date(iso);
  return `${`${d.getHours()}`.padStart(2, "0")}:${`${d.getMinutes()}`.padStart(2, "0")}`;
}

function note(over: Partial<ActivityLogEntry>): ActivityLogEntry {
  return {
    kind: "activity",
    id: "n1",
    createdAt: "2026-01-02T14:30:00Z",
    body: "a note",
    editedAt: null,
    deletedAt: null,
    replies: [],
    ...over,
  };
}

describe("timelineEntryToMarkdown — favorite mark", () => {
  test("a plain note has no ⭐ prefix", () => {
    const md = timelineEntryToMarkdown(note({}));
    expect(md).toBe(`- ${localTime("2026-01-02T14:30:00Z")} a note`);
  });

  test("an important note gets a ⭐ prefix after the time", () => {
    const md = timelineEntryToMarkdown(note({ important: true }));
    expect(md).toBe(`- ${localTime("2026-01-02T14:30:00Z")} ⭐ a note`);
  });

  test("an important reply gets a ⭐ prefix on its nested bullet", () => {
    const md = timelineEntryToMarkdown(
      note({
        replies: [
          {
            id: "r1",
            body: "fav reply",
            createdAt: "2026-01-02T14:31:00Z",
            important: true,
          },
          {
            id: "r2",
            body: "plain reply",
            createdAt: "2026-01-02T14:32:00Z",
          },
        ],
      }),
    );
    expect(md).toContain(
      `  - ${localTime("2026-01-02T14:31:00Z")} ⭐ fav reply`,
    );
    expect(md).toContain(
      `  - ${localTime("2026-01-02T14:32:00Z")} plain reply`,
    );
  });

  test("system lines keep the ℹ️ marker (unaffected by the favorite mark)", () => {
    const sys: SystemLogEntry = {
      kind: "system",
      id: "s1",
      createdAt: "2026-01-02T14:30:00Z",
      type: "item.created",
      message: "Created task 'X'",
      link: null,
      subjectTitle: null,
    };
    expect(timelineEntryToMarkdown(sys)).toBe(
      `- ${localTime("2026-01-02T14:30:00Z")} ℹ️ Created task 'X'`,
    );
  });
});
