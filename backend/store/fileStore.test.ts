import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { TodoItem } from "../../client/domain/types";
import { FsBlobs } from "./blobs";
import { FileStore, type PersistedBlob } from "./fileStore";

const KEY = "data.json";

// A fresh tmp dir backing an `FsBlobs`, plus the absolute path of `data.json`
// for the raw-disk assertions.
async function tmpStore(): Promise<{ blobs: FsBlobs; path: string }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-filestore-"));
  return { blobs: new FsBlobs(dir), path: join(dir, KEY) };
}

const item = (over: Partial<TodoItem> = {}): TodoItem => ({
  id: "a",
  title: "T",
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
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const blob = (items: TodoItem[]): PersistedBlob => ({
  items,
  logs: [],
  dailyTasks: [],
  notes: "",
  sessionStartedAt: null,
});

describe("FileStore", () => {
  test("load on a missing file starts empty", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    expect(await fs.load()).toEqual({
      items: [],
      logs: [],
      dailyTasks: [],
      notes: "",
      sessionStartedAt: null,
    });
  });

  test("save + flush round-trips through disk", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    fs.save(blob([item({ id: "a", title: "Hello" })]));
    await fs.flush();
    const reloaded = await new FileStore(blobs, KEY).load();
    expect(reloaded.items).toHaveLength(1);
    expect(reloaded.items[0].title).toBe("Hello");
  });

  test("the written file is valid, complete JSON (atomic, no temp leftover)", async () => {
    const { blobs, path } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    fs.save(blob([item({ id: "a" })]));
    await fs.flush();
    // Parsing the real file must succeed (a partial write would throw).
    const parsed = JSON.parse(await readFile(path, "utf8"));
    expect(parsed.items).toHaveLength(1);
    // The schema field is gone — the latest shape is the only truth.
    expect(parsed).not.toHaveProperty("schema");
  });

  test("dailyTasks round-trip through disk", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    fs.save({
      items: [],
      logs: [],
      dailyTasks: [
        {
          id: "m1",
          title: "Standup",
          done: false,
          completedAt: null,
          notes: "notes",
          starred: false,
          tags: [],
          logs: [],
          createdAt: "2026-06-06T09:00:00Z",
          updatedAt: "2026-06-06T09:00:00Z",
        },
      ],
      notes: "",
      sessionStartedAt: null,
    });
    await fs.flush();
    const reloaded = await new FileStore(blobs, KEY).load();
    expect(reloaded.dailyTasks).toHaveLength(1);
    expect(reloaded.dailyTasks[0].title).toBe("Standup");
    expect(reloaded.dailyTasks[0].notes).toBe("notes");
  });

  test("daily notes round-trip through disk", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    fs.save({
      items: [],
      logs: [],
      dailyTasks: [],
      notes: "today's reflections",
      sessionStartedAt: null,
    });
    await fs.flush();
    const reloaded = await new FileStore(blobs, KEY).load();
    expect(reloaded.notes).toBe("today's reflections");
  });

  test("logs round-trip through disk", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    fs.save({
      items: [],
      logs: [
        {
          kind: "activity",
          id: "l1",
          body: "a note",
          createdAt: "2026-06-06T12:00:00Z",
          editedAt: null,
          deletedAt: null,
          replies: [],
        },
        {
          kind: "system",
          id: "s1",
          type: "item.created",
          message: "Created 'X'",
          link: { kind: "item", id: "a" },
          subjectTitle: "X",
          createdAt: "2026-06-06T12:01:00Z",
        },
      ],
      dailyTasks: [],
      notes: "",
      sessionStartedAt: null,
    });
    await fs.flush();
    const reloaded = await new FileStore(blobs, KEY).load();
    expect(reloaded.logs).toHaveLength(2);
    const [user, system] = reloaded.logs;
    expect(user.kind === "activity" && user.body).toBe("a note");
    expect(system.kind === "system" && system.message).toBe("Created 'X'");
  });

  test("debounce collapses a burst into the last blob", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY, 5);
    fs.save(blob([item({ id: "a", title: "first" })]));
    fs.save(blob([item({ id: "a", title: "second" })]));
    fs.save(blob([item({ id: "a", title: "third" })]));
    await fs.flush();
    const reloaded = await new FileStore(blobs, KEY).load();
    expect(reloaded.items[0].title).toBe("third");
  });

  test("flush is a no-op when nothing is pending", async () => {
    const { blobs } = await tmpStore();
    const fs = new FileStore(blobs, KEY);
    await expect(fs.flush()).resolves.toBeUndefined();
  });

  test("a corrupt file is a hard error, not silent data loss", async () => {
    const { blobs, path } = await tmpStore();
    await writeFile(path, "{ not json", "utf8");
    await expect(new FileStore(blobs, KEY).load()).rejects.toThrow();
  });
});
