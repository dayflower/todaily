import { describe, expect, test } from "vitest";
import { serializeMeeting } from "./meetingMarkdown";
import type { Meeting } from "./types";

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: "m1",
  title: "Standup",
  done: false,
  completedAt: null,
  wiki: "Discussed the release.",
  comments: [],
  createdAt: "2026-06-08T09:00:00.000Z",
  updatedAt: "2026-06-08T09:30:00.000Z",
  ...over,
});

describe("serializeMeeting", () => {
  test("emits frontmatter, a Minutes section, and a Comments section", () => {
    const md = serializeMeeting(meeting());
    expect(md).toContain("id: m1");
    expect(md).toContain("title: Standup");
    expect(md).toContain("done: false");
    expect(md).toContain("completedAt: null");
    expect(md).toContain("createdAt: 2026-06-08T09:00:00.000Z");
    expect(md).toContain("updatedAt: 2026-06-08T09:30:00.000Z");
    expect(md).toContain("## Minutes");
    expect(md).toContain("Discussed the release.");
    expect(md).toContain("## Comments");
  });

  test("quotes a title that would break the key: value grammar", () => {
    const md = serializeMeeting(meeting({ title: "Q3: planning" }));
    expect(md).toContain('title: "Q3: planning"');
  });

  test("renders comments as time-stamped bullets, multi-line indented", () => {
    const md = serializeMeeting(
      meeting({
        comments: [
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
});
