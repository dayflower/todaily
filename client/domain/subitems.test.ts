import { describe, expect, test } from "vitest";
import { subitemDrafts } from "./subitems";

describe("subitemDrafts", () => {
  describe("bare mode (no task markers)", () => {
    test("a single plain line → one inbox subitem", () => {
      const r = subitemDrafts("buy milk");
      expect(r).toEqual([
        { title: "buy milk", status: "inbox", tags: [], description: "" },
      ]);
    });

    test("each non-empty line → its own inbox subitem", () => {
      const r = subitemDrafts("first\nsecond\nthird");
      expect(r.map((d) => d.title)).toEqual(["first", "second", "third"]);
      expect(r.every((d) => d.status === "inbox")).toBe(true);
    });

    test("blank / whitespace-only lines are dropped", () => {
      const r = subitemDrafts("  \n\nfoo\n   \nbar\n");
      expect(r.map((d) => d.title)).toEqual(["foo", "bar"]);
    });

    test("empty input → no drafts", () => {
      expect(subitemDrafts("")).toEqual([]);
      expect(subitemDrafts("   \n  ")).toEqual([]);
    });

    test("`#tag` / status tokens are NOT parsed in bare mode (verbatim title)", () => {
      const r = subitemDrafts("plain title #foo");
      expect(r).toEqual([
        {
          title: "plain title #foo",
          status: "inbox",
          tags: [],
          description: "",
        },
      ]);
    });
  });

  describe("checklist mode", () => {
    test("checkbox lines become tasks with their status", () => {
      const r = subitemDrafts("- [ ] todo\n- [x] done");
      expect(r.map((d) => ({ title: d.title, status: d.status }))).toEqual([
        { title: "todo", status: "inbox" },
        { title: "done", status: "done" },
      ]);
    });

    test("`#tag` tokens are lifted out of the title", () => {
      const r = subitemDrafts("- [ ] ship it #release #urgent");
      expect(r[0].title).toBe("ship it");
      expect(r[0].tags).toEqual(["release", "urgent"]);
    });

    test("nested checklist is flattened to one level", () => {
      const r = subitemDrafts("- [ ] parent\n    - [x] child");
      expect(r.map((d) => ({ title: d.title, status: d.status }))).toEqual([
        { title: "parent", status: "inbox" },
        { title: "child", status: "done" },
      ]);
    });

    test("a depth-3 line folds into the child's description, not a 3rd subitem", () => {
      const r = subitemDrafts("- [ ] a\n    - [ ] b\n        - [ ] c");
      expect(r.map((d) => d.title)).toEqual(["a", "b"]);
      expect(r[1]).toMatchObject({ title: "b", description: "c" });
    });
  });
});
