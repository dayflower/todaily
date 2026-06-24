import { describe, expect, test } from "vitest";
import { dailyTaskLinesToText, parseDailyTaskLines } from "./parseDailyTasks";

describe("parseDailyTaskLines", () => {
  test("one dailyTask per non-empty line", () => {
    expect(parseDailyTaskLines("Standup\nDesign review")).toEqual([
      "Standup",
      "Design review",
    ]);
  });

  test("strips leading bullet markers", () => {
    expect(parseDailyTaskLines("- Standup\n* Sync\n+ 1:1")).toEqual([
      "Standup",
      "Sync",
      "1:1",
    ]);
  });

  test("strips leading checkbox markers (checked or not)", () => {
    expect(
      parseDailyTaskLines("- [ ] Standup\n- [x] Retro\n- [X] Planning"),
    ).toEqual(["Standup", "Retro", "Planning"]);
  });

  test("strips ordered-list markers", () => {
    expect(parseDailyTaskLines("1. Standup\n2. Retro")).toEqual([
      "Standup",
      "Retro",
    ]);
  });

  test("drops blank lines and marker-only lines", () => {
    expect(parseDailyTaskLines("Standup\n\n- \n   \nRetro")).toEqual([
      "Standup",
      "Retro",
    ]);
  });

  test("keeps inner text verbatim — only the leading marker is removed", () => {
    expect(parseDailyTaskLines("- Plan: Q3 - roadmap")).toEqual([
      "Plan: Q3 - roadmap",
    ]);
  });

  test("tolerates leading indentation before the marker", () => {
    expect(parseDailyTaskLines("  - Standup")).toEqual(["Standup"]);
  });

  test("empty input yields no dailyTasks", () => {
    expect(parseDailyTaskLines("")).toEqual([]);
    expect(parseDailyTaskLines("\n  \n")).toEqual([]);
  });
});

describe("dailyTaskLinesToText", () => {
  test("joins titles one per line (round-trips clean titles)", () => {
    const titles = ["Standup", "Design review"];
    expect(dailyTaskLinesToText(titles)).toBe("Standup\nDesign review");
    expect(parseDailyTaskLines(dailyTaskLinesToText(titles))).toEqual(titles);
  });
});
