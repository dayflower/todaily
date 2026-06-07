import { describe, expect, test } from "vitest";
import { parseWikiTarget, wikiLinkName } from "./constants";

describe("parseWikiTarget", () => {
  test("plain name", () => {
    expect(parseWikiTarget("Foo")).toEqual({ name: "Foo" });
  });

  test("trims the name", () => {
    expect(parseWikiTarget("  Foo Bar  ")).toEqual({ name: "Foo Bar" });
  });

  test("name + alias (mirrors the daily-log `[[stem|title]]` shape)", () => {
    expect(parseWikiTarget("Foo|Bar")).toEqual({ name: "Foo", alias: "Bar" });
  });

  test("trims both sides of the alias split", () => {
    expect(parseWikiTarget(" Foo | Bar Baz ")).toEqual({
      name: "Foo",
      alias: "Bar Baz",
    });
  });
});

describe("wikiLinkName", () => {
  test("extracts the target from a full token", () => {
    expect(wikiLinkName("[[Foo]]")).toBe("Foo");
    expect(wikiLinkName("[[Foo|Bar]]")).toBe("Foo");
  });

  test("null for malformed / partial tokens", () => {
    expect(wikiLinkName("[[Foo")).toBeNull();
    expect(wikiLinkName("Foo]]")).toBeNull();
    expect(wikiLinkName("[[]]")).toBeNull();
    expect(wikiLinkName("text [[Foo]] text")).toBeNull(); // not a whole match
  });

  test("null for an empty target", () => {
    expect(wikiLinkName("[[   ]]")).toBeNull();
  });
});
