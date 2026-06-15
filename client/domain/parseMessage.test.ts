import { describe, expect, test } from "vitest";
import { bodyHasTag, parseMessage, renameWithTags } from "./parseMessage";

describe("renameWithTags", () => {
  test("lifts an inline #tag out of the title into the tags", () => {
    expect(renameWithTags("buy milk #errand", [])).toEqual({
      title: "buy milk",
      tags: ["errand"],
    });
  });

  test("merges lifted tags with existing ones, deduped", () => {
    expect(renameWithTags("ship it #release #urgent", ["urgent"])).toEqual({
      title: "ship it",
      tags: ["urgent", "release"],
    });
  });

  test("no hashtag → title verbatim (no whitespace rewrite), tags untouched", () => {
    const existing = ["keep"];
    const r = renameWithTags("plan  the  week", existing);
    expect(r.title).toBe("plan  the  week");
    expect(r.tags).toBe(existing); // same reference: nothing changed
  });

  test("Unicode tag, and a `C#`-style suffix is not lifted", () => {
    expect(renameWithTags("learn C# #日本語", [])).toEqual({
      title: "learn C#",
      tags: ["日本語"],
    });
  });

  test("a title that is only hashtags keeps its raw text", () => {
    expect(renameWithTags("#foo", [])).toEqual({
      title: "#foo",
      tags: ["foo"],
    });
  });
});

describe("bodyHasTag", () => {
  test("true when the body mentions the tag", () => {
    expect(bodyHasTag("hello #foo world", "foo")).toBe(true);
    expect(bodyHasTag("#foo at the start", "foo")).toBe(true);
    expect(bodyHasTag("trailing #foo", "foo")).toBe(true);
  });

  test("case-insensitive", () => {
    expect(bodyHasTag("ship #Foo notes", "foo")).toBe(true);
    expect(bodyHasTag("ship #foo notes", "FOO")).toBe(true);
  });

  test("matches one of several tags", () => {
    expect(bodyHasTag("#foo #bar #baz", "bar")).toBe(true);
  });

  test("does not match a substring (whole tag only)", () => {
    expect(bodyHasTag("#foobar", "foo")).toBe(false);
  });

  test("ignores a `#` glued to a preceding word (C# guard)", () => {
    expect(bodyHasTag("I love C# code", "c")).toBe(false);
  });

  test("false when the tag is absent", () => {
    expect(bodyHasTag("just a plain note", "foo")).toBe(false);
  });
});

describe("parseMessage", () => {
  describe("plain notes (no checkbox)", () => {
    test("a plain line is the whole note", () => {
      const r = parseMessage("just a thought");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("just a thought");
    });

    test("multi-paragraph prose keeps its shape", () => {
      const r = parseMessage("line one\n\nline two");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("line one\n\nline two");
    });

    test("empty / whitespace-only → no items and no note", () => {
      expect(parseMessage("")).toEqual({ items: [], note: null });
      expect(parseMessage("   \n\t\n")).toEqual({ items: [], note: null });
    });

    test("a non-checkbox list item is a note, not a task", () => {
      const r = parseMessage("- groceries");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("- groceries");
    });
  });

  describe("bracket → status", () => {
    const cases: Array<[string, string]> = [
      ["[ ]", "inbox"],
      ["[]", "inbox"],
      ["[inbox]", "inbox"],
      ["[ongoing]", "ongoing"],
      ["[active]", "ongoing"],
      ["[doing]", "doing"],
      ["[focus]", "doing"],
      ["[waiting]", "waiting"],
      ["[x]", "done"],
      ["[done]", "done"],
    ];
    for (const [prefix, status] of cases) {
      test(`${prefix} → ${status}`, () => {
        const r = parseMessage(`- ${prefix} task`);
        expect(r.items).toHaveLength(1);
        expect(r.items[0]).toMatchObject({ title: "task", status });
        expect(r.note).toBeNull();
      });
    }

    test("case-insensitive: [X] / [DONE] / [Active]", () => {
      expect(parseMessage("- [X] a").items[0].status).toBe("done");
      expect(parseMessage("- [DONE] a").items[0].status).toBe("done");
      expect(parseMessage("- [Active] a").items[0].status).toBe("ongoing");
    });

    test("unknown bracket content stays a note", () => {
      const r = parseMessage("- [wait] hmm");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("- [wait] hmm");
    });

    test("[foo] is not a task", () => {
      const r = parseMessage("- [foo] bar");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("- [foo] bar");
    });
  });

  describe("structure", () => {
    test("multi-line → N items", () => {
      const r = parseMessage("- [ ] one\n- [x] two\n- [ongoing] three");
      expect(r.items.map((i) => [i.title, i.status])).toEqual([
        ["one", "inbox"],
        ["two", "done"],
        ["three", "ongoing"],
      ]);
      expect(r.note).toBeNull();
    });

    test("nested checkbox → sub-item", () => {
      const r = parseMessage("- [ ] parent\n    - [x] child");
      expect(r.items).toHaveLength(1);
      expect(r.items[0].title).toBe("parent");
      expect(r.items[0].children).toEqual([
        { title: "child", status: "done", tags: [], description: "" },
      ]);
    });

    test("depth-3 checkbox is flattened into the sub-item description", () => {
      const r = parseMessage(
        "- [ ] parent\n    - [ ] child\n        - [ ] grandchild",
      );
      expect(r.items[0].children).toHaveLength(1);
      expect(r.items[0].children[0]).toMatchObject({
        title: "child",
        description: "grandchild",
      });
    });

    test("nested non-checkbox prose → item notes", () => {
      const r = parseMessage("- [ ] parent\n    some notes\n    more notes");
      expect(r.items[0].children).toEqual([]);
      expect(r.items[0].notes).toBe("some notes\nmore notes");
    });

    test("deeper non-checkbox prose → current sub-item description", () => {
      const r = parseMessage(
        "- [ ] parent\n    - [ ] child\n        detail line",
      );
      expect(r.items[0].children[0].description).toBe("detail line");
      expect(r.items[0].notes).toBe("");
    });

    test("mixed message → N items AND one note", () => {
      const r = parseMessage(
        "thinking out loud\n- [ ] buy milk\n- [x] call mom\nmore thoughts",
      );
      expect(r.items.map((i) => i.title)).toEqual(["buy milk", "call mom"]);
      expect(r.note).toBe("thinking out loud\nmore thoughts");
    });
  });

  describe("no-space checkbox (-[status])", () => {
    test("`-[waiting] task` is a task even without a space", () => {
      const r = parseMessage("-[waiting] ship it");
      expect(r.items).toHaveLength(1);
      expect(r.items[0]).toMatchObject({ title: "ship it", status: "waiting" });
      expect(r.note).toBeNull();
    });

    test("each bracket token works tight (`-[x]`, `*[ongoing]`, `1.[ ]`)", () => {
      expect(parseMessage("-[x] a").items[0]).toMatchObject({ status: "done" });
      expect(parseMessage("*[ongoing] b").items[0]).toMatchObject({
        status: "ongoing",
      });
      expect(parseMessage("1.[ ] c").items[0]).toMatchObject({
        status: "inbox",
      });
    });

    test("a tight non-status bracket stays prose (raw line kept)", () => {
      const r = parseMessage("-[foo] bar");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("-[foo] bar");
    });

    test("prose like `-5 degrees` is not turned into a list item", () => {
      const r = parseMessage("-5 degrees outside");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("-5 degrees outside");
    });

    test("nested no-space checkbox → sub-item", () => {
      const r = parseMessage("- [ ] parent\n    -[x] child");
      expect(r.items[0].children).toEqual([
        { title: "child", status: "done", tags: [], description: "" },
      ]);
    });
  });

  describe("#tag extraction", () => {
    test("trailing tags are lifted out of the title", () => {
      const r = parseMessage("- [ ] buy milk #shopping #urgent");
      expect(r.items[0]).toMatchObject({
        title: "buy milk",
        tags: ["shopping", "urgent"],
      });
    });

    test("a leading tag is lifted too, leaving the rest as the title", () => {
      const r = parseMessage("- [active] #work prep slides");
      expect(r.items[0]).toMatchObject({
        title: "prep slides",
        tags: ["work"],
      });
    });

    test("duplicate tags are de-duplicated", () => {
      const r = parseMessage("- [ ] a #x b #x");
      expect(r.items[0].tags).toEqual(["x"]);
    });

    test("a task with no tags gets an empty tag list", () => {
      expect(parseMessage("- [ ] plain").items[0].tags).toEqual([]);
    });

    test("sub-items carry their own tags", () => {
      const r = parseMessage("- [ ] parent #p\n    - [x] child #c");
      expect(r.items[0].tags).toEqual(["p"]);
      expect(r.items[0].children[0]).toMatchObject({
        title: "child",
        tags: ["c"],
      });
    });

    test("`#` mid-word (e.g. C#) is not a tag", () => {
      const r = parseMessage("- [ ] learn C# basics");
      expect(r.items[0].title).toBe("learn C# basics");
      expect(r.items[0].tags).toEqual([]);
    });

    test("tags are not extracted from plain notes", () => {
      const r = parseMessage("# heading-ish note");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("# heading-ish note");
    });
  });

  test("does not throw on pathological input", () => {
    expect(() => parseMessage("- [ ]\n    \n- [x]")).not.toThrow();
    expect(() => parseMessage("```\n- [ ] x\n```")).not.toThrow();
  });

  describe("bareBracketTasks (capture mode)", () => {
    test("a bare `[status] text` line is a task", () => {
      const r = parseMessage("[doing] ship it", { bareBracketTasks: true });
      expect(r.items).toHaveLength(1);
      expect(r.items[0]).toMatchObject({ title: "ship it", status: "doing" });
      expect(r.note).toBeNull();
    });

    test("`[ ]` / aliases still map their status, tags are lifted", () => {
      expect(
        parseMessage("[ ] plain", { bareBracketTasks: true }).items[0],
      ).toMatchObject({ title: "plain", status: "inbox" });
      const r = parseMessage("[active] fix #bug", { bareBracketTasks: true });
      expect(r.items[0]).toMatchObject({
        title: "fix",
        status: "ongoing",
        tags: ["bug"],
      });
    });

    test("a non-status bracket stays prose", () => {
      const r = parseMessage("[foo] bar", { bareBracketTasks: true });
      expect(r.items).toEqual([]);
      expect(r.note).toBe("[foo] bar");
    });

    test("off by default: a bare bracket line is a note", () => {
      const r = parseMessage("[doing] ship it");
      expect(r.items).toEqual([]);
      expect(r.note).toBe("[doing] ship it");
    });
  });
});
