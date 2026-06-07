import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ItemEvent } from "../../../client/domain/events";
import type { Item, LogEntry, Meeting } from "../../../client/domain/types";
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

// Stub wikilink-stem resolvers (the real ones are Vault.itemLinkTarget /
// Vault.meetingLinkTarget).
const linkTarget = (it: Item): string => `link-${it.id}`;
const meetingLinkTarget = (m: Meeting): string => `mlink-${m.id}`;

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
  waitingSince: null,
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
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );

    // one log + one curated event survive into the timeline
    expect(count).toBe(2);

    const files = await readdir(dir);
    expect(files).toEqual(["2026-06-06.md"]);

    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("# 2026-06-06");
    // Activity section keeps the full timeline: event (09:00) before note (09:30)
    expect(md).toContain("## Activity");
    expect(md).toContain("- 09:00 ✓ Created 'Buy milk'");
    expect(md).toContain("- 09:30 morning thoughts");
    expect(md.indexOf("09:00")).toBeLessThan(md.indexOf("09:30"));
  });

  test("lists items created today as wikilinks under Created", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [],
      [event({ id: 1, field: "created", itemId: "i1", at: at(9, 0) })],
      [item({ id: "i1", title: "Buy milk" })],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n- [[link-i1|Buy milk]]");
  });

  test("lists items marked Done today as wikilinks under Completed", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [],
      [
        event({
          id: 1,
          field: "status",
          itemId: "i2",
          oldValue: "active",
          newValue: "done",
          at: at(15, 0),
        }),
      ],
      [item({ id: "i2", title: "Ship release", status: "done" })],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Completed\n\n- [[link-i2|Ship release]]");
  });

  test("neutralizes ] and | in the wikilink alias", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [],
      [event({ id: 1, field: "created", itemId: "i3", at: at(9, 0) })],
      [item({ id: "i3", title: "fix [a] | b" })],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("- [[link-i3|fix [a) / b]]");
  });

  test("falls back to the title (no link) for an item created then deleted today", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [],
      [
        event({
          id: 1,
          field: "created",
          itemId: "gone",
          newValue: "Ephemeral task",
          at: at(9, 0),
        }),
      ],
      [], // item no longer present — deleted same day
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n- Ephemeral task");
  });

  test("renders _None._ under empty Created / Completed sections", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [log({ body: "just a note" })],
      [],
      [],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n_None._");
    expect(md).toContain("## Completed\n\n_None._");
  });

  test("indents continuation lines of a multi-line note under the bullet", async () => {
    const dir = await tmpDir();
    await exportDailyLog(
      [log({ body: "line one\nline two" })],
      [],
      [],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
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
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    expect(count).toBe(0);
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Activity\n\n_No activity._");
  });

  test("scopes to the given day, excluding other days' events", async () => {
    const dir = await tmpDir();
    const yesterday = new Date(2026, 5, 5, 9, 0).toISOString();
    const count = await exportDailyLog(
      [],
      [event({ id: 1, field: "created", at: yesterday })],
      [item()],
      [],
      dailyFile(dir),
      linkTarget,
      meetingLinkTarget,
      DAY,
    );
    expect(count).toBe(0);
  });
});
