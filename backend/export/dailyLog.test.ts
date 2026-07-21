import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type {
  ActivityLogEntry,
  DailyTask,
  LogEntry,
  SystemLogEntry,
  TodoItem,
} from "../../client/domain/types";
import { FsBlobs } from "../store/blobs";
import { exportDailyLog } from "./dailyLog";

async function tmpDir(): Promise<{ blobs: FsBlobs; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-daily-"));
  return { blobs: new FsBlobs(dir), dir };
}

// The daily key the tests write to (mirrors the vault convention loosely;
// exportDailyLog takes a vault-relative key over a `Blobs` backend).
const DAILY_KEY = "2026-06-06.md";

// Build a local-time instant on the reference day so the timeline's local-day
// filter (and the HH:MM prefix) are deterministic regardless of the host TZ.
function at(hour: number, minute: number): string {
  return new Date(2026, 5, 6, hour, minute).toISOString();
}
const DAY = new Date(2026, 5, 6, 12, 0);

// Stub wikilink-stem resolver (the real one is Vault.itemLinkTarget).
const linkTarget = (it: TodoItem): string => `link-${it.id}`;

const note = (over: Partial<ActivityLogEntry> = {}): LogEntry => ({
  kind: "activity",
  id: "l1",
  body: "a note",
  createdAt: at(9, 5),
  editedAt: null,
  deletedAt: null,
  replies: [],
  ...over,
});

const sys = (over: Partial<SystemLogEntry> = {}): LogEntry => ({
  kind: "system",
  id: "s1",
  createdAt: at(9, 0),
  type: "item.created",
  message: "Created 'Buy milk'",
  link: { kind: "item", id: "i1" },
  subjectTitle: "Buy milk",
  ...over,
});

const item = (over: Partial<TodoItem> = {}): TodoItem => ({
  id: "i1",
  title: "Buy milk",
  description: "",
  notes: "",
  logs: [],
  status: "inbox",
  horizon: "today",
  archivedAt: null,
  waitingSince: null,
  completedAt: null,
  droppedAt: null,
  starred: false,
  urgent: false,
  important: false,
  size: null,
  due: null,
  tags: [],
  parentId: null,
  createdAt: at(9, 0),
  updatedAt: at(9, 0),
  ...over,
});

describe("exportDailyLog", () => {
  test("writes a YYYY-MM-DD.md with time-prefixed, chronological entries", async () => {
    const { blobs, dir } = await tmpDir();
    const count = await exportDailyLog({
      blobs,
      logs: [
        sys({ createdAt: at(9, 0) }),
        note({ id: "l1", body: "morning thoughts", createdAt: at(9, 30) }),
      ],
      items: [item()],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });

    // one system line + one user note survive into the timeline
    expect(count).toBe(2);

    const files = await readdir(dir);
    expect(files).toEqual(["2026-06-06.md"]);

    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("# 2026-06-06");
    // Activity section keeps the full timeline: system (09:00) before note (09:30)
    expect(md).toContain("## Activity");
    expect(md).toContain("- 09:00 ℹ️ Created 'Buy milk'");
    expect(md).toContain("- 09:30 morning thoughts");
    expect(md.indexOf("09:00")).toBeLessThan(md.indexOf("09:30"));
  });

  test("lists items created today as wikilinks under Created", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [
        sys({
          type: "item.created",
          link: { kind: "item", id: "i1" },
          createdAt: at(9, 0),
        }),
      ],
      items: [item({ id: "i1", title: "Buy milk" })],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n- [[link-i1|Buy milk]]");
  });

  test("lists items marked Done today as wikilinks under Completed", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [
        sys({
          type: "item.done",
          message: "Marked 'Ship release' as Done",
          link: { kind: "item", id: "i2" },
          subjectTitle: "Ship release",
          createdAt: at(15, 0),
        }),
      ],
      items: [item({ id: "i2", title: "Ship release", status: "done" })],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Completed\n\n- [[link-i2|Ship release]]");
  });

  test("neutralizes ] and | in the wikilink alias", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [
        sys({
          type: "item.created",
          link: { kind: "item", id: "i3" },
          createdAt: at(9, 0),
        }),
      ],
      items: [item({ id: "i3", title: "fix [a] | b" })],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("- [[link-i3|fix [a) / b]]");
  });

  test("falls back to subjectTitle (no link) for an item created then deleted today", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [
        sys({
          type: "item.created",
          link: { kind: "item", id: "gone" },
          subjectTitle: "Ephemeral task",
          createdAt: at(9, 0),
        }),
      ],
      items: [],
      dailyTasks: // item no longer present — deleted same day
        [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n- Ephemeral task");
  });

  const dailyTask = (over: Partial<DailyTask> = {}): DailyTask => ({
    id: "m1",
    title: "Standup",
    done: false,
    completedAt: null,
    notes: "",
    starred: false,
    tags: [],
    logs: [],
    createdAt: at(9, 0),
    updatedAt: at(9, 0),
    ...over,
  });

  test("inlines the day's daily tasks as a checklist under Daily tasks", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [],
      items: [],
      dailyTasks: [
        dailyTask({ id: "m1", title: "Standup", done: true }),
        dailyTask({ id: "m2", title: "Review PRs", done: false }),
      ],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Daily tasks\n\n- [x] Standup\n- [ ] Review PRs\n");
  });

  test("inlines a `###` subsection with notes/comments for a task that has content", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [],
      items: [],
      dailyTasks: [
        dailyTask({ id: "m1", title: "Bare", done: true }),
        dailyTask({
          id: "m2",
          title: "1on1",
          notes: "Discussed the roadmap.",
          logs: [
            {
              id: "c1",
              body: "Follow up next week",
              createdAt: at(10, 0),
            },
          ],
        }),
      ],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    // The checklist lists both; only the one with content gets a subsection.
    expect(md).toContain("- [x] Bare\n- [ ] 1on1\n");
    expect(md).toContain("### 1on1\n\nDiscussed the roadmap.\n");
    expect(md).toContain("Follow up next week");
    expect(md).not.toContain("### Bare");
  });

  test("renders _None._ under Daily tasks when the day had none", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [],
      items: [],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Daily tasks\n\n_None._");
  });

  test("renders _None._ under empty Created / Completed sections", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [note({ body: "just a note" })],
      items: [],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Created\n\n_None._");
    expect(md).toContain("## Completed\n\n_None._");
  });

  test("indents continuation lines of a multi-line note under the bullet", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [note({ body: "line one\nline two" })],
      items: [],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("- 09:05 line one\n  line two");
  });

  test("renders _No activity._ for an empty day", async () => {
    const { blobs, dir } = await tmpDir();
    const count = await exportDailyLog({
      blobs,
      logs: [],
      items: [item()],
      dailyTasks: [],
      notes: "",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    expect(count).toBe(0);
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain("## Activity\n\n_No activity._");
  });

  test("emits the day's notes as lede prose before ## Created", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [],
      items: [],
      dailyTasks: [],
      notes: "Today's reflection.\n\nSecond paragraph with a [[wikilink]].",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    expect(md).toContain(
      "# 2026-06-06\n\nToday's reflection.\n\nSecond paragraph with a [[wikilink]].\n",
    );
    // The prose block precedes the Created section.
    expect(md.indexOf("Today's reflection.")).toBeLessThan(
      md.indexOf("## Created"),
    );
  });

  test("omits the notes block entirely when notes are empty (or blank)", async () => {
    const { blobs, dir } = await tmpDir();
    await exportDailyLog({
      blobs,
      logs: [],
      items: [],
      dailyTasks: [],
      notes: "   \n  ",
      dailyKey: DAILY_KEY,
      linkTarget,
      day: DAY,
    });
    const md = await readFile(join(dir, "2026-06-06.md"), "utf8");
    // No prose, no placeholder — the heading is immediately followed by ## Created.
    expect(md.startsWith("# 2026-06-06\n\n## Created")).toBe(true);
  });

  test("keeps a session crossing midnight whole (no calendar-day filter)", async () => {
    // The bug this fixes: a session started on 6/9 whose EOD runs at
    // 6/10 must still export every 6/9 entry. `day` = 6/10 (the working day's
    // file/heading) no longer drops the prior-day entries.
    const { blobs } = await tmpDir();
    const nextDay = new Date(2026, 5, 10, 4, 0);
    const yesterdayCreate = new Date(2026, 5, 9, 22, 0).toISOString();
    const yesterdayDone = new Date(2026, 5, 9, 23, 30).toISOString();
    const nextDayNote = new Date(2026, 5, 10, 1, 0).toISOString();
    const count = await exportDailyLog({
      blobs,
      logs: [
        sys({
          id: "s-create",
          type: "item.created",
          link: { kind: "item", id: "i1" },
          createdAt: yesterdayCreate,
        }),
        sys({
          id: "s-done",
          type: "item.done",
          message: "Marked 'Buy milk' as Done",
          link: { kind: "item", id: "i1" },
          createdAt: yesterdayDone,
        }),
        note({ id: "l1", body: "late thoughts", createdAt: nextDayNote }),
      ],
      items: [item({ id: "i1", title: "Buy milk", status: "done" })],
      dailyTasks: [],
      notes: "",
      dailyKey: "20260610.md",
      linkTarget,
      day: nextDay,
    });
    // All three entries survive into the Activity section.
    expect(count).toBe(3);
    const md = await blobs.read("20260610.md");
    // The heading/filename come from `day` (the working day = 6/10)…
    expect(md).toContain("# 2026-06-10");
    // …but 6/9's Created / Completed rows and the activity are all kept.
    expect(md).toContain("## Created\n\n- [[link-i1|Buy milk]]");
    expect(md).toContain("## Completed\n\n- [[link-i1|Buy milk]]");
    expect(md).toContain("late thoughts");
  });
});
