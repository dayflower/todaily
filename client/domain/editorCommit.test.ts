import { describe, expect, test } from "vitest";
import { decideCommit } from "./editorCommit";

describe("decideCommit", () => {
  test("empty draft deletes (Slack-style)", () => {
    expect(decideCommit("", "old body")).toEqual({ kind: "delete" });
  });

  test("whitespace-only draft trims to empty and deletes", () => {
    expect(decideCommit("   \n\t ", "old body")).toEqual({ kind: "delete" });
  });

  test("changed body saves the trimmed text", () => {
    expect(decideCommit("  new body  ", "old body")).toEqual({
      kind: "save",
      body: "new body",
    });
  });

  test("unchanged body is a no-op", () => {
    expect(decideCommit("same", "same")).toEqual({ kind: "noop" });
  });

  test("body that differs only by surrounding whitespace is a no-op", () => {
    expect(decideCommit("  same  ", "same")).toEqual({ kind: "noop" });
  });
});
