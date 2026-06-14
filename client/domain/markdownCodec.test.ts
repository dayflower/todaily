import { describe, expect, test } from "vitest";
import {
  commentToMarkdown,
  emitString,
  emitTag,
  emitTags,
  needsQuote,
  parseComments,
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

describe("commentToMarkdown / parseComments", () => {
  test("single-line comment", () => {
    const md = commentToMarkdown({
      id: "c1",
      body: "A comment",
      createdAt: "2026-06-05T10:00:00Z",
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z A comment");
  });

  test("multi-line body is indented two spaces", () => {
    const md = commentToMarkdown({
      id: "c1",
      body: "first line\nsecond line",
      createdAt: "2026-06-05T10:00:00Z",
    });
    expect(md).toBe("- 2026-06-05T10:00:00Z first line\n  second line");
  });

  test("round-trips body and createdAt (ids minted fresh)", () => {
    const md = [
      commentToMarkdown({
        id: "c1",
        body: "first line\nsecond line",
        createdAt: "2026-06-05T10:00:00Z",
      }),
      commentToMarkdown({
        id: "c2",
        body: "another",
        createdAt: "2026-06-05T11:00:00Z",
      }),
    ].join("\n");
    const parsed = parseComments(md);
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

  test("empty section parses to no comments", () => {
    expect(parseComments("")).toEqual([]);
  });
});
