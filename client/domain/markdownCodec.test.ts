import { describe, expect, test } from "vitest";
import {
  emitString,
  emitTag,
  emitTags,
  entryLogToMarkdown,
  needsQuote,
  parseLogs,
  parseTags,
} from "./markdownCodec";

describe("needsQuote", () => {
  test("quotes empty / reserved literals", () => {
    expect(needsQuote("")).toBe(true);
    expect(needsQuote("null")).toBe(true);
    expect(needsQuote("true")).toBe(true);
    expect(needsQuote("false")).toBe(true);
  });

  test("quotes edge whitespace and structural characters", () => {
    expect(needsQuote(" leading")).toBe(true);
    expect(needsQuote("trailing ")).toBe(true);
    expect(needsQuote("a: b")).toBe(true);
    expect(needsQuote("with #")).toBe(true);
    expect(needsQuote('q"x')).toBe(true);
    expect(needsQuote("line\nbreak")).toBe(true);
    expect(needsQuote("has [brackets]")).toBe(true);
  });

  test("quotes things that look like numbers", () => {
    expect(needsQuote("42")).toBe(true);
    expect(needsQuote("-7")).toBe(true);
  });

  test("leaves plain text bare", () => {
    expect(needsQuote("plain")).toBe(false);
    expect(needsQuote("Do the work")).toBe(false);
  });
});

describe("emitString", () => {
  test("JSON-quotes only when needed", () => {
    expect(emitString("plain")).toBe("plain");
    expect(emitString("a: b")).toBe('"a: b"');
    expect(emitString("")).toBe('""');
  });
});

describe("emitTag / emitTags", () => {
  test("quotes tags that would confuse the [a, b] grammar", () => {
    expect(emitTag("plain")).toBe("plain");
    expect(emitTag("")).toBe('""');
    expect(emitTag("a,b")).toBe('"a,b"');
    expect(emitTag("with space")).toBe('"with space"');
    expect(emitTag('q"x')).toBe('"q\\"x"');
  });

  test("emits an inline array", () => {
    expect(emitTags(["foo", "bar"])).toBe("[foo, bar]");
    expect(emitTags([])).toBe("[]");
    expect(emitTags(["with space", "a,b"])).toBe('["with space", "a,b"]');
  });
});

describe("parseTags", () => {
  test("round-trips with emitTags across special characters", () => {
    const tags = ["with space", "a,b", "plain", 'q"x'];
    expect(parseTags(emitTags(tags))).toEqual(tags);
  });

  test("parses bare and quoted values", () => {
    expect(parseTags("[foo, bar]")).toEqual(["foo", "bar"]);
    expect(parseTags("[]")).toEqual([]);
    expect(parseTags('["a, b", c]')).toEqual(["a, b", "c"]);
  });

  test("returns empty for a non-array value", () => {
    expect(parseTags("not an array")).toEqual([]);
  });
});

describe("entryLogToMarkdown / parseLogs", () => {
  test("single-line comment", () => {
    const md = entryLogToMarkdown({
      id: "c1",
      body: "A comment",
      createdAt: "2026-06-05T10:00:00Z",
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z A comment");
  });

  test("multi-line body is indented two spaces", () => {
    const md = entryLogToMarkdown({
      id: "c1",
      body: "first line\nsecond line",
      createdAt: "2026-06-05T10:00:00Z",
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z first line\n  second line");
  });

  test("a system entry gets the ℹ️ marker", () => {
    const md = entryLogToMarkdown({
      kind: "system",
      id: "s1",
      createdAt: "2026-06-05T10:00:00Z",
      message: "Moved task 'X' to Week",
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z ℹ️ Moved task 'X' to Week");
  });

  test("round-trips comments and createdAt (ids minted fresh)", () => {
    const md = [
      entryLogToMarkdown({
        id: "c1",
        body: "first line\nsecond line",
        createdAt: "2026-06-05T10:00:00Z",
      }),
      entryLogToMarkdown({
        id: "c2",
        body: "another",
        createdAt: "2026-06-05T11:00:00Z",
      }),
    ].join("\n");
    const parsed = parseLogs(md);
    expect(parsed).toEqual([
      expect.objectContaining({
        body: "first line\nsecond line",
        createdAt: "2026-06-05T10:00:00Z",
      }),
      expect.objectContaining({
        body: "another",
        createdAt: "2026-06-05T11:00:00Z",
      }),
    ]);
    expect(parsed[0].id).toBeTruthy();
  });

  test("a ℹ️ line parses back to a system entry (message only)", () => {
    const parsed = parseLogs("- 2026-06-05T10:00:00Z ℹ️ Moved task 'X' to Week");
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      kind: "system",
      createdAt: "2026-06-05T10:00:00Z",
      message: "Moved task 'X' to Week",
    });
  });

  test("empty section parses to no entries", () => {
    expect(parseLogs("")).toEqual([]);
  });

  test("a favorite comment round-trips its ⭐ mark", () => {
    const md = entryLogToMarkdown({
      id: "c1",
      body: "important note",
      createdAt: "2026-06-05T10:00:00Z",
      important: true,
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z ⭐ important note");
    const parsed = parseLogs(md);
    expect(parsed[0]).toEqual(
      expect.objectContaining({
        body: "important note",
        createdAt: "2026-06-05T10:00:00Z",
        important: true,
      }),
    );
  });

  test("a plain comment parses with no `important` / `replies` keys", () => {
    const parsed = parseLogs("- 2026-06-05T10:00:00Z plain");
    expect(parsed[0]).not.toHaveProperty("important");
    expect(parsed[0]).not.toHaveProperty("replies");
  });

  test("replies (and their ⭐ marks) round-trip as nested bullets", () => {
    const md = entryLogToMarkdown({
      id: "c1",
      body: "parent",
      createdAt: "2026-06-05T10:00:00Z",
      replies: [
        {
          id: "r1",
          body: "a reply",
          createdAt: "2026-06-05T10:01:00Z",
        },
        {
          id: "r2",
          body: "fav reply\nsecond line",
          createdAt: "2026-06-05T10:02:00Z",
          important: true,
        },
      ],
    });
    expect(md).toBe(
      [
        "- 2026-06-05T10:00:00Z parent",
        "  - 2026-06-05T10:01:00Z a reply",
        "  - 2026-06-05T10:02:00Z ⭐ fav reply",
        "    second line",
      ].join("\n"),
    );
    const parsed = parseLogs(md);
    expect(parsed).toHaveLength(1);
    const entry = parsed[0];
    if (entry.kind === "system") throw new Error("expected a comment");
    expect(entry.replies).toHaveLength(2);
    expect(entry.replies?.[0]).toEqual(
      expect.objectContaining({ body: "a reply" }),
    );
    expect(entry.replies?.[0]).not.toHaveProperty("important");
    expect(entry.replies?.[1]).toEqual(
      expect.objectContaining({
        body: "fav reply\nsecond line",
        important: true,
      }),
    );
  });

  test("a comment body's own `- ` list item is not mistaken for a reply", () => {
    // The list line is serialized two-space-indented; its first token is not an
    // ISO timestamp, so it stays a body continuation rather than a reply bullet.
    const md = entryLogToMarkdown({
      id: "c1",
      body: "intro\n- bullet one\n- bullet two",
      createdAt: "2026-06-05T10:00:00Z",
    });
    const parsed = parseLogs(md);
    expect(parsed).toHaveLength(1);
    const entry = parsed[0];
    if (entry.kind === "system") throw new Error("expected a comment");
    expect(entry.body).toBe("intro\n- bullet one\n- bullet two");
    expect(entry.replies).toBeUndefined();
  });
});
