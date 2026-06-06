import { describe, expect, test } from "vitest";
import { parseMessage } from "./parseMessage";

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
      ["[active]", "active"],
      ["[focus]", "focus"],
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
      expect(parseMessage("- [Active] a").items[0].status).toBe("active");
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
      const r = parseMessage("- [ ] one\n- [x] two\n- [active] three");
      expect(r.items.map((i) => [i.title, i.status])).toEqual([
        ["one", "inbox"],
        ["two", "done"],
        ["three", "active"],
      ]);
      expect(r.note).toBeNull();
    });

    test("nested checkbox → sub-item", () => {
      const r = parseMessage("- [ ] parent\n    - [x] child");
      expect(r.items).toHaveLength(1);
      expect(r.items[0].title).toBe("parent");
      expect(r.items[0].children).toEqual([
        { title: "child", status: "done", detail: "" },
      ]);
    });

    test("depth-3 checkbox is flattened into the sub-item detail", () => {
      const r = parseMessage(
        "- [ ] parent\n    - [ ] child\n        - [ ] grandchild",
      );
      expect(r.items[0].children).toHaveLength(1);
      expect(r.items[0].children[0]).toMatchObject({
        title: "child",
        detail: "grandchild",
      });
    });

    test("nested non-checkbox prose → item wiki", () => {
      const r = parseMessage("- [ ] parent\n    some notes\n    more notes");
      expect(r.items[0].children).toEqual([]);
      expect(r.items[0].wiki).toBe("some notes\nmore notes");
    });

    test("deeper non-checkbox prose → current sub-item detail", () => {
      const r = parseMessage(
        "- [ ] parent\n    - [ ] child\n        detail line",
      );
      expect(r.items[0].children[0].detail).toBe("detail line");
      expect(r.items[0].wiki).toBe("");
    });

    test("mixed message → N items AND one note", () => {
      const r = parseMessage(
        "thinking out loud\n- [ ] buy milk\n- [x] call mom\nmore thoughts",
      );
      expect(r.items.map((i) => i.title)).toEqual(["buy milk", "call mom"]);
      expect(r.note).toBe("thinking out loud\nmore thoughts");
    });
  });

  test("does not throw on pathological input", () => {
    expect(() => parseMessage("- [ ]\n    \n- [x]")).not.toThrow();
    expect(() => parseMessage("```\n- [ ] x\n```")).not.toThrow();
  });
});
