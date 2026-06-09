import { describe, expect, test } from "vitest";
import { HASHTAG_MATCH_REGEX, hashtagName } from "./constants";

describe("hashtagName", () => {
  test("extracts the name from a full token", () => {
    expect(hashtagName("#foo")).toBe("foo");
    expect(hashtagName("#foo_bar-1")).toBe("foo_bar-1");
    expect(hashtagName("#123")).toBe("123");
  });

  test("Unicode tag names work", () => {
    expect(hashtagName("#日本語")).toBe("日本語");
  });

  test("null for malformed / partial tokens", () => {
    expect(hashtagName("foo")).toBeNull(); // no leading #
    expect(hashtagName("#")).toBeNull(); // empty name
    expect(hashtagName("#foo bar")).toBeNull(); // not a whole match
    expect(hashtagName("text #foo")).toBeNull(); // not anchored
  });

  test("not confused with a Markdown heading (`# foo`)", () => {
    // A heading has a space right after `#`, so no name follows it directly.
    expect(hashtagName("# foo")).toBeNull();
    expect(hashtagName("## bar")).toBeNull();
  });
});

describe("HASHTAG_MATCH_REGEX", () => {
  test("finds a hashtag inside a run of text, indexed at the #", () => {
    const m = HASHTAG_MATCH_REGEX.exec("see #foo here");
    expect(m).not.toBeNull();
    expect(m?.[0]).toBe("#foo"); // no leading space (zero-width lookbehind)
    expect(m?.index).toBe("see ".length); // lands on the '#'
  });

  test("matches at the very start of a string", () => {
    const m = HASHTAG_MATCH_REGEX.exec("#foo bar");
    expect(m?.[0]).toBe("#foo");
    expect(m?.index).toBe(0);
  });

  test("does NOT match a `#` glued to a preceding word (C#, a#b)", () => {
    expect(HASHTAG_MATCH_REGEX.exec("C#")).toBeNull();
    expect(HASHTAG_MATCH_REGEX.exec("a#b")).toBeNull();
  });

  test("does NOT match a Markdown heading marker (`# foo`)", () => {
    expect(HASHTAG_MATCH_REGEX.exec("# foo")).toBeNull();
    expect(HASHTAG_MATCH_REGEX.exec("## bar")).toBeNull();
  });
});
