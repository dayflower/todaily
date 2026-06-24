import { describe, expect, test } from "vitest";
import { type CommandAction, validateActions } from "./commandActions";

describe("validateActions", () => {
  test("a single append-log object", () => {
    const r = validateActions({ action: "append-log", body: "hi" });
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      { action: "append-log", body: "hi" },
    ]);
  });

  test("an array of actions", () => {
    const r = validateActions([
      { action: "append-log", body: "a" },
      { action: "create-daily-task", items: [{ title: "Standup" }] },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      { action: "append-log", body: "a" },
      { action: "create-daily-task", items: [{ title: "Standup" }] },
    ]);
  });

  test("the { actions: [...] } envelope", () => {
    const r = validateActions({
      actions: [{ action: "create-daily-task", items: [{ title: "1:1" }] }],
    });
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      { action: "create-daily-task", items: [{ title: "1:1" }] },
    ]);
  });

  test("create-daily-task carries optional per-item notes and trims/drops blank titles", () => {
    const r = validateActions({
      action: "create-daily-task",
      items: [
        { title: "  Standup ", notes: "daily sync" },
        { title: "" },
        { title: "Review" },
      ],
    });
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      {
        action: "create-daily-task",
        items: [{ title: "Standup", notes: "daily sync" }, { title: "Review" }],
      },
    ]);
  });

  test("create-daily-task carries an optional star flag (JSON key `star`)", () => {
    const r = validateActions({
      action: "create-daily-task",
      items: [
        { title: "Important", star: true },
        { title: "Plain", star: false },
        { title: "Bare" },
      ],
    });
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      {
        action: "create-daily-task",
        items: [
          { title: "Important", starred: true },
          { title: "Plain", starred: false },
          { title: "Bare" },
        ],
      },
    ]);
  });

  test("create-daily-task normalizes optional per-item tags (#-strip, trim, dedupe)", () => {
    const r = validateActions({
      action: "create-daily-task",
      items: [
        { title: "Tagged", tags: ["#work", " urgent ", "work", ""] },
        { title: "Bad tags", tags: "nope" },
        { title: "Non-string tags", tags: [1, "ok"] },
      ],
    });
    expect(r.errors).toEqual([]);
    expect(r.valid).toEqual<CommandAction[]>([
      {
        action: "create-daily-task",
        items: [
          { title: "Tagged", tags: ["work", "urgent"] },
          { title: "Bad tags" },
          { title: "Non-string tags", tags: ["ok"] },
        ],
      },
    ]);
  });

  test("null / empty output is valid with no actions", () => {
    expect(validateActions(null)).toEqual({ valid: [], errors: [] });
    expect(validateActions(undefined)).toEqual({ valid: [], errors: [] });
  });

  test("unknown action is reported, valid siblings still pass", () => {
    const r = validateActions([
      { action: "frobnicate", x: 1 },
      { action: "append-log", body: "ok" },
    ]);
    expect(r.valid).toEqual<CommandAction[]>([
      { action: "append-log", body: "ok" },
    ]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toContain('unknown action "frobnicate"');
  });

  test("append-log requires a non-empty body", () => {
    const r = validateActions({ action: "append-log", body: "   " });
    expect(r.valid).toEqual([]);
    expect(r.errors[0]).toContain("append-log");
  });

  test("create-daily-task requires a non-empty items array", () => {
    expect(
      validateActions({ action: "create-daily-task", items: [] }).valid,
    ).toEqual([]);
    const r = validateActions({
      action: "create-daily-task",
      items: [{ title: "" }],
    });
    expect(r.valid).toEqual([]);
    expect(r.errors[0]).toContain("create-daily-task");
  });

  test("create-daily-task without an items array is rejected", () => {
    const r = validateActions({ action: "create-daily-task", title: "x" });
    expect(r.valid).toEqual([]);
    expect(r.errors[0]).toContain('"items" must be an array');
  });

  test("missing action field is reported", () => {
    const r = validateActions({ body: "no action" });
    expect(r.valid).toEqual([]);
    expect(r.errors[0]).toContain('missing string "action"');
  });

  test("a non-object scalar output is rejected", () => {
    const r = validateActions("just a string");
    expect(r.valid).toEqual([]);
    expect(r.errors).toHaveLength(1);
  });
});
