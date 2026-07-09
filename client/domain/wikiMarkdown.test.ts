import { describe, expect, test } from "vitest";
import type { WikiPage } from "./types";
import { parseWiki, serializeWiki } from "./wikiMarkdown";

function makePage(over: Partial<WikiPage> = {}): WikiPage {
  return {
    name: "Project Ideas",
    body: "Some notes\n\n- one\n- two",
    tags: [],
    logs: [],
    starred: false,
    ...over,
  };
}

// Round-trip is identity modulo log-entry ids (not serialized — minted fresh on
// parse), mirroring itemMarkdown's contract.
function stripLogIds(page: WikiPage): WikiPage {
  return { ...page, logs: page.logs.map((e) => ({ ...e, id: "" })) };
}

function roundTrips(page: WikiPage): void {
  const parsed = parseWiki(page.name, serializeWiki(page));
  expect(stripLogIds(parsed)).toEqual(stripLogIds(page));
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
        logs: [{ id: "c1", body: "first", createdAt: "2026-06-05T10:00:00Z" }],
      }),
    );
  });

  test("comments interleaved with a system entry (lossy)", () => {
    const page = makePage({
      tags: ["x"],
      logs: [
        {
          kind: "system",
          id: "s1",
          createdAt: "2026-06-05T09:00:00Z",
          message: "Changed tags of wiki page 'Project Ideas' to #x",
        },
        { id: "c1", body: "a note", createdAt: "2026-06-05T10:00:00Z" },
      ],
    });
    const parsed = parseWiki(page.name, serializeWiki(page));
    expect(parsed.logs[0]).toMatchObject({
      kind: "system",
      message: "Changed tags of wiki page 'Project Ideas' to #x",
    });
    expect("body" in parsed.logs[1] && parsed.logs[1].body).toBe("a note");
  });

  test("tags and multi-line / multiple comments", () => {
    roundTrips(
      makePage({
        tags: ["with space", "a,b", 'q"x'],
        logs: [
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

  test("a body's trailing blank lines survive alongside comments", () => {
    // The `## Comments` separator must not eat the body's own trailing newlines
    // (regression: parseWiki used to strip all trailing whitespace).
    roundTrips(
      makePage({
        body: "line1\n\nline2\n\n\n",
        logs: [{ id: "c1", body: "hi", createdAt: "2026-06-05T10:00:00Z" }],
      }),
    );
  });

  test("trailing blank lines survive on a plain page (verbatim path)", () => {
    roundTrips(makePage({ body: "abc\n\n\n" }));
  });

  test("starred only (no tags/comments)", () => {
    roundTrips(makePage({ starred: true }));
  });

  test("starred alongside tags and a foreign-frontmatter body", () => {
    roundTrips(
      makePage({
        body: "---\naliases: [Foo]\n---\n\n# Heading",
        tags: ["x"],
        starred: true,
      }),
    );
  });

  test("comment ids are not preserved (minted fresh)", () => {
    const page = makePage({
      logs: [{ id: "original", body: "x", createdAt: "2026-06-05T10:00:00Z" }],
    });
    const parsed = parseWiki(page.name, serializeWiki(page));
    expect(parsed.logs[0].id).not.toBe("original");
    expect(parsed.logs[0].id).toBeTruthy();
  });
});

describe("serializeWiki output shape", () => {
  test("a plain page is the body verbatim (no frontmatter / section)", () => {
    expect(serializeWiki(makePage({ body: "bar\nbaz" }))).toBe("bar\nbaz");
  });

  test("starring a plain page adds only a `starred: true` frontmatter line", () => {
    const md = serializeWiki(makePage({ body: "hello", starred: true }));
    expect(md).toBe("---\nstarred: true\n---\n\nhello");
  });

  test("starred + tags share one frontmatter block (tags before starred)", () => {
    const md = serializeWiki(
      makePage({ body: "hello", tags: ["x"], starred: true }),
    );
    expect(md).toBe("---\ntags: [x]\nstarred: true\n---\n\nhello");
  });

  test("tags add a frontmatter line; comments add a trailing section", () => {
    const md = serializeWiki(
      makePage({
        body: "hello",
        tags: ["foo", "bar"],
        logs: [{ id: "c1", body: "hi", createdAt: "2026-06-05T10:00:00Z" }],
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
      logs: [],
      starred: false,
    });
  });

  test("a foreign-frontmatter note (no Todaily tags) keeps the frontmatter in body", () => {
    const raw = "---\naliases: [x]\n---\n\n# Heading";
    expect(parseWiki("Obsidian Note", raw)).toEqual({
      name: "Obsidian Note",
      body: raw,
      tags: [],
      logs: [],
      starred: false,
    });
  });
});
