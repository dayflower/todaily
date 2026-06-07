import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ItemEvent } from "../../../client/domain/events";
import type { Item, LogEntry } from "../../../client/domain/types";
import { exportDailyLog } from "./dailyLog";

async function tmpDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "todaily-daily-"));
}

// The daily file path the tests write to (mirrors the vault convention loosely;
// exportDailyLog now takes a resolved file path).
const dailyFile = (dir: string): string => join(dir, "2026-06-06.md");

// Build a local-time instant on the reference day so the timeline's local-day
// filter (and the HH:MM prefix) are deterministic regardless of the host TZ.
function at(hour: number, minute: number): string {
  return new Date(2026, 5, 6, hour, minute).toISOString();
}
const DAY = new Date(2026, 5, 6, 12, 0);

const log = (over: Partial<LogEntry> = {}): LogEntry => ({
  id: "l1",
  body: "a note",
  createdAt: at(9, 5),
  editedAt: null,
  deletedAt: null,
  ...over,
});

const event = (over: Partial<ItemEvent> = {}): ItemEvent => ({
  id: 1,
  itemId: "i1",
  field: "created",
  oldValue: null,
  newValue: null,
  at: at(9, 0),
  ...over,
});

const item = (over: Partial<Item> = {}): Item => ({
  id: "i1",
  title: "Buy milk",
  detail: "",
  wiki: "",
  comments: [],
  status: "inbox",
  horizon: "today",
  archivedAt: null,
  starred: false,
  size: null,
  tags: [],
  parentId: null,
  createdAt: at(9, 0),
  updatedAt: at(9, 0),
  ...over,
});

describe("exportDailyLog", () => {
  test("writes a YYYY-MM-DD.md with time-prefixed, chronological entries", async () => {
    const dir = await tmpDir();
    const count = await exportDailyLog(
      [log({ id: "l1", body: "morning thoughts", createdAt: at(9, 30) })],
      [event({ id: 1, field: "created", at: at(9, 0) })],
      [item()],
      dailyFile(dir),
      DAY,
    );

    // one log + one curated event survive into the timeline
    expect(count).toBe(2);

    const files = await readdir(dir);
    expect(files).toEqual(["2026-06-06.md"]);

    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("# 2026-06-06");
    // event (09:00) before note (09:30), each time-prefixed
    expect(md).toContain("- 09:00 ✓ Created 'Buy milk'");
    expect(md).toContain("- 09:30 morning thoughts");
    expect(md.indexOf("09:00")).toBeLessThan(md.indexOf("09:30"));
  });

  test("indents continuation lines of a multi-line note under the bullet", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [log({ body: "line one\nline two" })],
      [],
      [],
      dailyFile(dir),
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("- 09:05 line one\n  line two");
  });

  test("only curated events surface; non-curated are skipped", async () => {
    const dir = await tmpDir();
    const count = await exportDailyLog(
      [],
      [event({ id: 2, field: "status", newValue: "waiting", at: at(10, 0) })],
      [item()],
      dailyFile(dir),
      DAY,
    );
    expect(count).toBe(0);
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("_No activity._");
  });

  test("scopes to the given day, excluding other days' events", async () => {
    const dir = await tmpDir();
    const yesterday = new Date(2026, 5, 5, 9, 0).toISOString();
    const count = await exportDailyLog(
      [],
      [event({ id: 1, field: "created", at: yesterday })],
      [item()],
      dailyFile(dir),
      DAY,
    );
    expect(count).toBe(0);
  });
});
