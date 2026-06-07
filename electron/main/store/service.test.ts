import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { NewItem } from "../../../client/domain/types";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";

async function openService(): Promise<{ service: TodoService; path: string }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-service-"));
  const path = join(dir, "data.json");
  const service = await TodoService.open(new FileStore(path, 1));
  return { service, path };
}

const newItem = (over: Partial<NewItem> = {}): NewItem => ({
  title: "New",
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
  ...over,
});

describe("TodoService", () => {
  test("create mints id + timestamps and logs a created event", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Hello" }));
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBe(created.updatedAt);
    const events = await service.events(created.id);
    expect(events).toHaveLength(1);
    expect(events[0].field).toBe("created");
  });

  test("data survives a restart (flush, then reopen the same file)", async () => {
    const { service, path } = await openService();
    const created = await service.create(newItem({ title: "Persisted" }));
    await service.flush();

    const reopened = await TodoService.open(new FileStore(path, 1));
    const items = await reopened.list();
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Persisted");
    // The reloaded event log still answers per-item event queries.
    expect(await reopened.events(created.id)).toHaveLength(1);
  });

  test("editing N fields produces N field events", async () => {
    const { service } = await openService();
    const created = await service.create(newItem());
    await service.update(created.id, {
      title: "Renamed",
      status: "ongoing",
      starred: true,
    });
    const fields = (await service.events(created.id)).map((e) => e.field);
    expect(fields).toContain("title");
    expect(fields).toContain("status");
    expect(fields).toContain("starred");
  });

  test("tag changes emit granular tag_added / tag_removed events", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ tags: ["a"] }));
    await service.update(created.id, { tags: ["b"] });
    const fields = (await service.events(created.id)).map((e) => e.field);
    expect(fields).toContain("tag_added"); // b
    expect(fields).toContain("tag_removed"); // a
  });

  test("archiveDone moves done items and logs a horizon event", async () => {
    const { service } = await openService();
    const done = await service.create(newItem({ status: "done" }));
    await service.create(newItem({ status: "inbox" }));

    const updated = await service.archiveDone();
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe(done.id);
    expect(updated[0].horizon).toBe("archived");
    expect(updated[0].archivedAt).toBe(updated[0].updatedAt);

    const fields = (await service.events(done.id)).map((e) => e.field);
    expect(fields).toContain("horizon");
  });

  test("single-level parent guard rejects parenting to a child", async () => {
    const { service } = await openService();
    const parent = await service.create(newItem({ title: "parent" }));
    const child = await service.create(
      newItem({ title: "child", parentId: parent.id }),
    );
    // grandchild → child is two levels: must reject.
    await expect(
      service.create(newItem({ title: "grandchild", parentId: child.id })),
    ).rejects.toThrow();
  });

  test("guard rejects nesting an item that already has children", async () => {
    const { service } = await openService();
    const parent = await service.create(newItem({ title: "parent" }));
    await service.create(newItem({ parentId: parent.id }));
    const other = await service.create(newItem({ title: "other" }));
    // Making `parent` a child of `other` would push its children to level 2.
    await expect(
      service.update(parent.id, { parentId: other.id }),
    ).rejects.toThrow();
  });

  test("guard rejects an unknown parent", async () => {
    const { service } = await openService();
    await expect(
      service.create(newItem({ parentId: "missing" })),
    ).rejects.toThrow();
  });

  test("update rejects an unknown id", async () => {
    const { service } = await openService();
    await expect(service.update("nope", { title: "x" })).rejects.toThrow();
  });

  test("remove cascades to sub-todos", async () => {
    const { service } = await openService();
    const parent = await service.create(newItem({ title: "parent" }));
    const child = await service.create(newItem({ parentId: parent.id }));
    await service.remove(parent.id);
    const ids = (await service.list()).map((i) => i.id);
    expect(ids).not.toContain(parent.id);
    expect(ids).not.toContain(child.id);
  });

  test("appendLog / editLog / removeLog CRUD a note and persists it", async () => {
    const { service, path } = await openService();
    const entry = await service.appendLog("hello");
    expect(entry.editedAt).toBeNull();
    await service.editLog(entry.id, "hello again");
    await service.flush();

    // The note survives a restart.
    const reopened = await TodoService.open(new FileStore(path, 1));
    let tl = await reopened.timeline();
    const note = tl.find((e) => e.kind === "log");
    expect(note?.kind === "log" && note.entry.body).toBe("hello again");

    await reopened.removeLog(entry.id);
    tl = await reopened.timeline();
    expect(tl.some((e) => e.kind === "log")).toBe(false);
  });

  test("timeline interleaves a note and a curated event in time order", async () => {
    const { service } = await openService();
    await service.create(newItem({ title: "Buy milk" }));
    await service.appendLog("a thought");

    const tl = await service.timeline();
    expect(tl.map((e) => e.kind)).toContain("event");
    expect(tl.map((e) => e.kind)).toContain("log");
    const ats = tl.map((e) => e.at);
    expect([...ats].sort()).toEqual(ats);
  });

  test("clearLogs clears the day's logs but keeps items and events", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Keep me" }));
    await service.appendLog("a note");

    service.clearLogs();

    expect(await service.list()).toHaveLength(1);
    expect(await service.events(created.id)).toHaveLength(1);
    const tl = await service.timeline();
    expect(tl.some((e) => e.kind === "log")).toBe(false);
  });
});
