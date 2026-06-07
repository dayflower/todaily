import { describe, expect, test } from "vitest";
import { meetingLinesToText, parseMeetingLines } from "./parseMeetings";

describe("parseMeetingLines", () => {
  test("one meeting per non-empty line", () => {
    expect(parseMeetingLines("Standup\nDesign review")).toEqual([
      "Standup",
      "Design review",
    ]);
  });

  test("strips leading bullet markers", () => {
    expect(parseMeetingLines("- Standup\n* Sync\n+ 1:1")).toEqual([
      "Standup",
      "Sync",
      "1:1",
    ]);
  });

  test("strips leading checkbox markers (checked or not)", () => {
    expect(
      parseMeetingLines("- [ ] Standup\n- [x] Retro\n- [X] Planning"),
    ).toEqual(["Standup", "Retro", "Planning"]);
  });

  test("strips ordered-list markers", () => {
    expect(parseMeetingLines("1. Standup\n2. Retro")).toEqual([
      "Standup",
      "Retro",
    ]);
  });

  test("drops blank lines and marker-only lines", () => {
    expect(parseMeetingLines("Standup\n\n- \n   \nRetro")).toEqual([
      "Standup",
      "Retro",
    ]);
  });

  test("keeps inner text verbatim — only the leading marker is removed", () => {
    expect(parseMeetingLines("- Plan: Q3 - roadmap")).toEqual([
      "Plan: Q3 - roadmap",
    ]);
  });

  test("tolerates leading indentation before the marker", () => {
    expect(parseMeetingLines("  - Standup")).toEqual(["Standup"]);
  });

  test("empty input yields no meetings", () => {
    expect(parseMeetingLines("")).toEqual([]);
    expect(parseMeetingLines("\n  \n")).toEqual([]);
  });
});

describe("meetingLinesToText", () => {
  test("joins titles one per line (round-trips clean titles)", () => {
    const titles = ["Standup", "Design review"];
    expect(meetingLinesToText(titles)).toBe("Standup\nDesign review");
    expect(parseMeetingLines(meetingLinesToText(titles))).toEqual(titles);
  });
});
