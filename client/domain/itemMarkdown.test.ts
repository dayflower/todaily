import { describe, expect, test } from "vitest";
import { parseItem, serializeItem } from "./itemMarkdown";
import type { TodoItem } from "./types";

function makeItem(over: Partial<TodoItem> = {}): TodoItem {
  return {
    id: "abc123",
    title: "Do the hard work",
    description: "Some description",
    notes: "Some notes",
    logs: [],
    status: "doing",
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    completedAt: null,
    droppedAt: null,
    starred: false,
    urgent: false,
    important: false,
    size: "M",
    due: null,
    tags: ["foo", "bar"],
    parentId: null,
    createdAt: "2026-06-03T19:12:42+09:00",
    updatedAt: "2026-06-07T11:38:42+09:00",
    ...over,
  };
}

// Round-trip is identity modulo log-entry ids (not serialized — minted fresh on
// parse). Compare with entry ids stripped so the contract is precise.
function stripLogIds(item: TodoItem): TodoItem {
  return {
    ...item,
    logs: item.logs.map((e) => ({ ...e, id: "" })),
  };
}

function roundTrips(item: TodoItem): void {
  const parsed = parseItem(serializeItem(item));
  expect(stripLogIds(parsed)).toEqual(stripLogIds(item));
}

describe("serializeItem / parseItem round-trip", () => {
  test("a representative item", () => {
    roundTrips(makeItem());
  });

  test("empty description and notes", () => {
    roundTrips(makeItem({ description: "", notes: "" }));
  });

  test("multi-line description", () => {
    roundTrips(makeItem({ description: "line one\nline two\n\nline four" }));
  });

  test("size: null", () => {
    roundTrips(makeItem({ size: null }));
  });

  test("parentId set", () => {
    roundTrips(makeItem({ parentId: "parent-xyz" }));
  });

  test("urgency / importance flags", () => {
    roundTrips(makeItem({ urgent: true, important: false }));
    roundTrips(makeItem({ urgent: false, important: true }));
    roundTrips(makeItem({ urgent: true, important: true }));
  });

  test("free-text due date", () => {
    roundTrips(makeItem({ due: "end of next week" }));
  });

  test("due with a colon and quotes", () => {
    roundTrips(makeItem({ due: 'by 12:00 "sharp"' }));
  });

  test("archived item", () => {
    roundTrips(
      makeItem({
        horizon: "archived",
        archivedAt: "2026-06-07T20:00:00+09:00",
      }),
    );
  });

  test("title with a colon and quotes", () => {
    roundTrips(makeItem({ title: 'Fix: the "weird" bug' }));
  });

  test("empty tags", () => {
    roundTrips(makeItem({ tags: [] }));
  });

  test("tags with special characters", () => {
    roundTrips(makeItem({ tags: ["with space", "a,b", "plain", 'q"x'] }));
  });

  test("a title that looks like a literal", () => {
    roundTrips(makeItem({ title: "null" }));
    roundTrips(makeItem({ title: "true" }));
    roundTrips(makeItem({ title: "42 things" }));
  });

  test("single comment", () => {
    roundTrips(
      makeItem({
        logs: [
          { id: "c1", body: "A comment", createdAt: "2026-06-05T10:00:00Z" },
        ],
      }),
    );
  });

  test("multi-line and multiple comments", () => {
    roundTrips(
      makeItem({
        logs: [
          {
            id: "c1",
            body: "first line\nsecond line",
            createdAt: "2026-06-05T10:00:00Z",
          },
          { id: "c2", body: "another", createdAt: "2026-06-05T11:00:00Z" },
        ],
      }),
    );
  });

  test("comments interleaved with system entries (system round-trips lossy)", () => {
    const item = makeItem({
      logs: [
        {
          kind: "system",
          id: "s1",
          createdAt: "2026-06-05T09:00:00Z",
          message: "Moved task 'X' to Week",
        },
        { id: "c1", body: "a note", createdAt: "2026-06-05T10:00:00Z" },
      ],
    });
    const parsed = parseItem(serializeItem(item));
    expect(parsed.logs).toHaveLength(2);
    // The system entry keeps only kind + createdAt + message (no type / link).
    expect(parsed.logs[0]).toMatchObject({
      kind: "system",
      createdAt: "2026-06-05T09:00:00Z",
      message: "Moved task 'X' to Week",
    });
    expect("body" in parsed.logs[1] && parsed.logs[1].body).toBe("a note");
  });

  test("comment favorites + replies round-trip (ids minted fresh)", () => {
    const item = makeItem({
      logs: [
        {
          id: "c1",
          body: "important parent",
          createdAt: "2026-06-05T10:00:00Z",
          important: true,
          replies: [
            { id: "r1", body: "a reply", createdAt: "2026-06-05T10:01:00Z" },
            {
              id: "r2",
              body: "fav reply",
              createdAt: "2026-06-05T10:02:00Z",
              important: true,
            },
          ],
        },
      ],
    });
    const parsed = parseItem(serializeItem(item));
    expect(parsed.logs).toHaveLength(1);
    const entry = parsed.logs[0];
    if (entry.kind === "system") throw new Error("expected a comment");
    expect(entry.important).toBe(true);
    expect(entry.body).toBe("important parent");
    expect(entry.replies).toHaveLength(2);
    expect(entry.replies?.[0]).toMatchObject({ body: "a reply" });
    expect(entry.replies?.[0]).not.toHaveProperty("important");
    expect(entry.replies?.[1]).toMatchObject({
      body: "fav reply",
      important: true,
    });
  });

  test("comment ids are not preserved (minted fresh)", () => {
    const item = makeItem({
      logs: [{ id: "original", body: "x", createdAt: "2026-06-05T10:00:00Z" }],
    });
    const parsed = parseItem(serializeItem(item));
    expect(parsed.logs[0].id).not.toBe("original");
    expect(parsed.logs[0].id).toBeTruthy();
  });
});

describe("serializeItem output shape", () => {
  test("frontmatter uses bare scalars and human-readable tags", () => {
    const md = serializeItem(makeItem());
    expect(md).toContain("id: abc123");
    expect(md).toContain("status: doing");
    expect(md).toContain("tags: [foo, bar]");
    expect(md).toContain("parentId: null");
    expect(md).toContain("size: M");
    expect(md).toContain("urgent: false");
    expect(md).toContain("important: false");
    expect(md).toContain("due: null");
    expect(md).toContain("## Description");
    expect(md).toContain("## Notes");
    expect(md).toContain("## Comments");
  });
});

describe("parseItem reads legacy headers", () => {
  test("`## Detail` / `## Wiki` map to description / notes", () => {
    const legacy = serializeItem(makeItem())
      .replace("## Description", "## Detail")
      .replace("## Notes", "## Wiki");
    const parsed = parseItem(legacy);
    expect(parsed.description).toBe("Some description");
    expect(parsed.notes).toBe("Some notes");
  });

  test("a file without a `due` line parses to null", () => {
    const legacy = serializeItem(makeItem({ due: "someday" })).replace(
      "due: someday\n",
      "",
    );
    expect(parseItem(legacy).due).toBeNull();
  });

  test("a file without urgent / important lines defaults them to false", () => {
    const legacy = serializeItem(makeItem({ urgent: true, important: true }))
      .replace("urgent: true\n", "")
      .replace("important: true\n", "");
    const parsed = parseItem(legacy);
    expect(parsed.urgent).toBe(false);
    expect(parsed.important).toBe(false);
  });
});
