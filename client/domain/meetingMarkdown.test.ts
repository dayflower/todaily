import { describe, expect, test } from "vitest";
import { serializeMeeting } from "./meetingMarkdown";
import type { MeetingItem } from "./types";

const meeting = (over: Partial<MeetingItem> = {}): MeetingItem => ({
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

describe("serializeMeeting", () => {
  test("emits frontmatter, a Notes section, and a Comments section", () => {
    const md = serializeMeeting(meeting());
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
    const md = serializeMeeting(meeting({ tags: ["work", "q3 plan"] }));
    expect(md).toContain('tags: [work, "q3 plan"]');
  });

  test("quotes a title that would break the key: value grammar", () => {
    const md = serializeMeeting(meeting({ title: "Q3: planning" }));
    expect(md).toContain('title: "Q3: planning"');
  });

  test("renders comments as time-stamped bullets, multi-line indented", () => {
    const md = serializeMeeting(
      meeting({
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
    const md = serializeMeeting(
      meeting({
        logs: [
          {
            kind: "system",
            id: "s1",
            createdAt: "2026-06-08T09:05:00.000Z",
            message: "Completed meeting 'Standup'",
          },
        ],
      }),
    );
    expect(md).toContain(
      "- 2026-06-08T09:05:00.000Z ℹ️ Completed meeting 'Standup'",
    );
  });
});
