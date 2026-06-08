import { describe, expect, test } from "vitest";
import type { WikiPage } from "./types";
import { parseWiki, serializeWiki } from "./wikiMarkdown";

function makePage(over: Partial<WikiPage> = {}): WikiPage {
  return {
    name: "Project Ideas",
    body: "Some notes\n\n- one\n- two",
    tags: [],
    comments: [],
    ...over,
  };
}

// Round-trip is identity modulo comment ids (not serialized — minted fresh on
// parse), mirroring itemMarkdown's contract.
function stripCommentIds(page: WikiPage): WikiPage {
  return { ...page, comments: page.comments.map((c) => ({ ...c, id: "" })) };
}

function roundTrips(page: WikiPage): void {
  const parsed = parseWiki(page.name, serializeWiki(page));
  expect(stripCommentIds(parsed)).toEqual(stripCommentIds(page));
}

describe("serializeWiki / parseWiki round-trip", () => {
  test("a plain page (no tags, no comments)", () => {
    roundTrips(makePage());
  });

  test("tags only", () => {
    roundTrips(makePage({ tags: ["a", "b"] }));
  });

  test("comments only", () => {
    roundTrips(
      makePage({
        comments: [
          { id: "c1", body: "first", createdAt: "2026-06-05T10:00:00Z" },
        ],
      }),
    );
  });

  test("tags and multi-line / multiple comments", () => {
    roundTrips(
      makePage({
        tags: ["with space", "a,b", 'q"x'],
        comments: [
          {
            id: "c1",
            body: "line one\nline two",
            createdAt: "2026-06-05T10:00:00Z",
          },
          { id: "c2", body: "another", createdAt: "2026-06-05T11:00:00Z" },
        ],
      }),
    );
  });

  test("a body that already has its own (Obsidian) frontmatter, plus tags", () => {
    // `aliases` is foreign — Todaily must carry it through and only manage `tags`.
    roundTrips(
      makePage({
        body: "---\naliases: [Foo, Bar]\n---\n\n# Heading\n\nbody",
        tags: ["x"],
      }),
    );
  });

  test("comment ids are not preserved (minted fresh)", () => {
    const page = makePage({
      comments: [
        { id: "original", body: "x", createdAt: "2026-06-05T10:00:00Z" },
      ],
    });
    const parsed = parseWiki(page.name, serializeWiki(page));
    expect(parsed.comments[0].id).not.toBe("original");
    expect(parsed.comments[0].id).toBeTruthy();
  });
});

describe("serializeWiki output shape", () => {
  test("a plain page is the body verbatim (no frontmatter / section)", () => {
    expect(serializeWiki(makePage({ body: "bar\nbaz" }))).toBe("bar\nbaz");
  });

  test("tags add a frontmatter line; comments add a trailing section", () => {
    const md = serializeWiki(
      makePage({
        body: "hello",
        tags: ["foo", "bar"],
        comments: [{ id: "c1", body: "hi", createdAt: "2026-06-05T10:00:00Z" }],
      }),
    );
    expect(md).toContain("tags: [foo, bar]");
    expect(md.startsWith("---\n")).toBe(true);
    expect(md).toContain("## Comments");
    expect(md).toContain("- 2026-06-05T10:00:00Z hi");
  });

  test("tags merge into existing frontmatter, preserving foreign keys", () => {
    const md = serializeWiki(
      makePage({ body: "---\naliases: [Foo]\n---\n\nbody", tags: ["x"] }),
    );
    expect(md).toContain("aliases: [Foo]");
    expect(md).toContain("tags: [x]");
  });
});

describe("parseWiki", () => {
  test("a page with no Todaily frontmatter parses to empty tags/comments", () => {
    expect(parseWiki("Foo", "just a body")).toEqual({
      name: "Foo",
      body: "just a body",
      tags: [],
      comments: [],
    });
  });

  test("a foreign-frontmatter note (no Todaily tags) keeps the frontmatter in body", () => {
    const raw = "---\naliases: [x]\n---\n\n# Heading";
    expect(parseWiki("Obsidian Note", raw)).toEqual({
      name: "Obsidian Note",
      body: raw,
      tags: [],
      comments: [],
    });
  });
});
