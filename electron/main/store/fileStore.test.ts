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
  description: "",
  notes: "",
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
  schema: 8,
  items,
  logs: [],
  meetings: [],
  notes: "",
});

describe("FileStore", () => {
  test("load on a missing file starts empty at the current schema", async () => {
    const fs = new FileStore(await tmpFile());
    expect(await fs.load()).toEqual({
      schema: 8,
      items: [],
      logs: [],
      meetings: [],
      notes: "",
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
    expect(parsed.schema).toBe(8);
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

  test("a schema-3 file upgrades to the current schema with an empty meetings array", async () => {
    const path = await tmpFile();
    // A pre-meetings file: schema 3, no `meetings` field. Its archived items were
    // already relocated when it was written at 3, so no vault is needed — the
    // bump is pure shape (backfill meetings, drop events).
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
    expect(loaded.schema).toBe(8);
    expect(loaded.meetings).toEqual([]);
    expect(loaded.items).toHaveLength(1);
    expect(loaded).not.toHaveProperty("events");
  });

  test("a schema-4 file upgrades to the current schema: logs tagged user, events dropped", async () => {
    const path = await tmpFile();
    // A pre-unified-log file: schema 4, with an old item-coupled `events[]` and
    // untagged (user-only) `logs[]`. The 4→5 jump tags every log entry as
    // `kind: "user"` and discards `events[]` (day-scoped + pre-release).
    await writeFile(
      path,
      JSON.stringify({
        schema: 4,
        items: [item({ id: "a" })],
        events: [{ id: 1, itemId: "a", field: "created", at: "x" }],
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
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(8);
    expect(loaded).not.toHaveProperty("events");
    expect(loaded.logs).toHaveLength(1);
    expect(loaded.logs[0]).toMatchObject({ kind: "user", body: "a note" });
  });

  test("a schema-5 file upgrades to the current schema: meeting `wiki` → `notes`, `tags` backfilled", async () => {
    const path = await tmpFile();
    // A pre-rename file: schema 5, with the meeting notes body under the old
    // `wiki` key and no `tags`. The 5→6 jump renames it to `notes` (preserving
    // the body) and backfills `tags: []`.
    await writeFile(
      path,
      JSON.stringify({
        schema: 5,
        items: [],
        logs: [],
        meetings: [
          {
            id: "m1",
            title: "Standup",
            done: false,
            completedAt: null,
            wiki: "decided X",
            comments: [],
            createdAt: "2026-06-06T09:00:00Z",
            updatedAt: "2026-06-06T09:00:00Z",
          },
        ],
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(8);
    expect(loaded.meetings).toHaveLength(1);
    expect(loaded.meetings[0].notes).toBe("decided X");
    expect(loaded.meetings[0].tags).toEqual([]);
    expect(loaded.meetings[0]).not.toHaveProperty("wiki");
  });

  test("a schema-6 file upgrades to the current schema: daily `notes` backfilled", async () => {
    const path = await tmpFile();
    // A pre-daily-notes file: schema 6, no `notes` field. The jump to the current
    // schema backfills the day-scoped daily-notes document as an empty string.
    await writeFile(
      path,
      JSON.stringify({
        schema: 6,
        items: [item({ id: "a" })],
        logs: [],
        meetings: [],
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(8);
    expect(loaded.notes).toBe("");
    expect(loaded.items).toHaveLength(1);
  });

  test("a schema-7 file upgrades to schema 8: item `detail`/`wiki` → `description`/`notes`", async () => {
    const path = await tmpFile();
    // A pre-rename file: schema 7, with each item's long-form fields under the
    // original `detail` / `wiki` keys (and no `description`). The 7→8 jump renames
    // them, preserving the bodies — otherwise the renderer crashes on
    // `item.description.trim()`.
    await writeFile(
      path,
      JSON.stringify({
        schema: 7,
        items: [
          {
            id: "a",
            title: "T",
            detail: "the detail",
            wiki: "the wiki",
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
          },
        ],
        logs: [],
        meetings: [],
        notes: "",
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.schema).toBe(8);
    expect(loaded.items[0].description).toBe("the detail");
    expect(loaded.items[0].notes).toBe("the wiki");
    expect(loaded.items[0]).not.toHaveProperty("detail");
    expect(loaded.items[0]).not.toHaveProperty("wiki");
  });

  test("meetings round-trip through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save({
      schema: 8,
      items: [],
      logs: [],
      meetings: [
        {
          id: "m1",
          title: "Standup",
          done: false,
          completedAt: null,
          notes: "notes",
          tags: [],
          comments: [],
          createdAt: "2026-06-06T09:00:00Z",
          updatedAt: "2026-06-06T09:00:00Z",
        },
      ],
      notes: "",
    });
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.meetings).toHaveLength(1);
    expect(reloaded.meetings[0].title).toBe("Standup");
    expect(reloaded.meetings[0].notes).toBe("notes");
  });

  test("daily notes round-trip through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save({
      schema: 8,
      items: [],
      logs: [],
      meetings: [],
      notes: "today's reflections",
    });
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.notes).toBe("today's reflections");
  });

  test("a current-schema file from an earlier shape is normalized (meeting `tags`, item keys)", async () => {
    const path = await tmpFile();
    // A file already at the current schema but from an earlier *shape* of it: a
    // meeting without `tags`, and an item still carrying the old `detail`/`wiki`
    // keys. The current-schema load path must normalize both to the full shape.
    await writeFile(
      path,
      JSON.stringify({
        schema: 8,
        items: [
          {
            id: "a",
            title: "T",
            detail: "legacy detail",
            wiki: "legacy wiki",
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
          },
        ],
        logs: [],
        meetings: [
          {
            id: "m1",
            title: "Standup",
            done: false,
            completedAt: null,
            notes: "decided X",
            comments: [],
            createdAt: "2026-06-06T09:00:00Z",
            updatedAt: "2026-06-06T09:00:00Z",
          },
        ],
        notes: "",
      }),
    );
    const loaded = await new FileStore(path).load();
    expect(loaded.meetings[0].tags).toEqual([]);
    expect(loaded.meetings[0].notes).toBe("decided X");
    expect(loaded.items[0].description).toBe("legacy detail");
    expect(loaded.items[0].notes).toBe("legacy wiki");
  });

  test("logs round-trip through disk", async () => {
    const path = await tmpFile();
    const fs = new FileStore(path);
    fs.save({
      schema: 8,
      items: [],
      logs: [
        {
          kind: "user",
          id: "l1",
          body: "a note",
          createdAt: "2026-06-06T12:00:00Z",
          editedAt: null,
          deletedAt: null,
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
      meetings: [],
      notes: "",
    });
    await fs.flush();
    const reloaded = await new FileStore(path).load();
    expect(reloaded.logs).toHaveLength(2);
    const [user, system] = reloaded.logs;
    expect(user.kind === "user" && user.body).toBe("a note");
    expect(system.kind === "system" && system.message).toBe("Created 'X'");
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
