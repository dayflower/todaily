import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Item } from "../../../client/domain/types";
import { FileStore, type PersistedBlob } from "./fileStore";

async function tmpFile(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-filestore-"));
  return join(dir, "data.json");
}

const item = (over: Partial<Item> = {}): Item => ({
  id: "a",
  title: "T",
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
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const blob = (items: Item[]): PersistedBlob => ({
  schema: 2,
  items,
  events: [],
  logs: [],
  meetings: [],
});

describe("FileStore", () => {
  test("load on a missing file starts empty at the current schema", async () => {
    const fs = new FileStore(await tmpFile());
    expect(await fs.load()).toEqual({
      schema: 4,
      items: [],
      events: [],
      logs: [],
      meetings: [],
    });
  });

  test("save + flush round-trips through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save(blob([item({ id: "a", title: "Hello" })]));
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.items).toHaveLength(1);
    expect(reloaded.items[0].title).toBe("Hello");
  });

  test("the written file is valid, complete JSON (atomic, no temp leftover)", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save(blob([item({ id: "a" })]));
    await fs.flush();
    // Parsing the real file must succeed (a partial write would throw).
    const parsed = JSON.parse(await readFile(path, "utf8"));
    expect(parsed.schema).toBe(2);
  });

  test("a schema-1 file upgrades to schema 2 with an empty logs array", async () => {
    const path = await tmpFile();
    // An existing pre-activity-log file: schema 1, no `logs` field.
    await writeFile(
      path,
      JSON.stringify({ schema: 1, items: [item({ id: "a" })], events: [] }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(2);
    expect(loaded.logs).toEqual([]);
    expect(loaded.items).toHaveLength(1);
  });

  test("a schema-3 file upgrades to schema 4 with an empty meetings array", async () => {
    const path = await tmpFile();
    // A pre-meetings file: schema 3, no `meetings` field. Its archived items were
    // already relocated when it was written at 3, so no vault is needed — the
    // 3→4 bump is pure shape (backfill meetings).
    await writeFile(
      path,
      JSON.stringify({
        schema: 3,
        items: [item({ id: "a" })],
        events: [],
        logs: [],
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(4);
    expect(loaded.meetings).toEqual([]);
    expect(loaded.items).toHaveLength(1);
  });

  test("meetings round-trip through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save({
      schema: 4,
      items: [],
      events: [],
      logs: [],
      meetings: [
        {
          id: "m1",
          title: "Standup",
          done: false,
          completedAt: null,
          wiki: "notes",
          comments: [],
          createdAt: "2026-06-06T09:00:00Z",
          updatedAt: "2026-06-06T09:00:00Z",
        },
      ],
    });
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.meetings).toHaveLength(1);
    expect(reloaded.meetings[0].title).toBe("Standup");
  });

  test("logs round-trip through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save({
      schema: 2,
      items: [],
      events: [],
      logs: [
        {
          id: "l1",
          body: "a note",
          createdAt: "2026-06-06T12:00:00Z",
          editedAt: null,
          deletedAt: null,
        },
      ],
      meetings: [],
    });
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.logs).toHaveLength(1);
    expect(reloaded.logs[0].body).toBe("a note");
  });

  test("debounce collapses a burst into the last blob", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path, 5);
    fs.save(blob([item({ id: "a", title: "first" })]));
    fs.save(blob([item({ id: "a", title: "second" })]));
    fs.save(blob([item({ id: "a", title: "third" })]));
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.items[0].title).toBe("third");
  });

  test("flush is a no-op when nothing is pending", async () => {
    const fs = new FileStore(await tmpFile());
    await expect(fs.flush()).resolves.toBeUndefined();
  });

  test("a corrupt file is a hard error, not silent data loss", async () => {
    const path = await tmpFile();
    await writeFile(path, "{ not json", "utf8");
    await expect(new FileStore(path).load()).rejects.toThrow();
  });

  test("an unsupported schema is rejected", async () => {
    const path = await tmpFile();
    await writeFile(
      path,
      JSON.stringify({ schema: 99, items: [], events: [] }),
    );
    await expect(new FileStore(path).load()).rejects.toThrow(/schema/);
  });
});
