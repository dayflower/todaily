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
  waitingSince: null,
  starred: false,
  size: null,
  tags: [],
  parentId: null,
  ...over,
});

describe("TodoService", () => {
  test("create mints id + timestamps and surfaces a created milestone", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Hello" }));
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBe(created.updatedAt);
    const tl = await service.timeline();
    const ev = tl.find((e) => e.kind === "event");
    expect(ev?.kind === "event" && ev.text).toBe("Created 'Hello'");
  });

  test("data survives a restart (flush, then reopen the same file)", async () => {
    const { service, path } = await openService();
    await service.create(newItem({ title: "Persisted" }));
    await service.flush();

    const reopened = await TodoService.open(new FileStore(path, 1));
    const items = await reopened.list();
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Persisted");
  });

  test("only milestone changes surface as curated events", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Task" }));
    // Non-milestone edits (rename, ongoing status, star) surface nothing new…
    await service.update(created.id, {
      title: "Renamed",
      status: "ongoing",
      starred: true,
      tags: ["x"],
    });
    let tl = await service.timeline();
    expect(tl.filter((e) => e.kind === "event")).toHaveLength(1); // just `created`
    // …but → done does.
    await service.update(created.id, { status: "done" });
    tl = await service.timeline();
    const texts = tl
      .filter((e) => e.kind === "event")
      .map((e) => (e.kind === "event" ? e.text : ""));
    expect(texts).toContain("Marked 'Renamed' as Done");
  });

  test("endOfDay returns null (clearing the day) when no vault is configured", async () => {
    const { service } = await openService();
    await service.create(newItem({ status: "done" }));
    await service.appendLog("a note");
    // The test service has no vault, so EOD can't write files — but it still
    // clears the day's streams (the archiving pipeline is covered in
    // service.endOfDay.test.ts against a temp vault).
    expect(await service.endOfDay()).toBeNull();
    const tl = await service.timeline();
    expect(tl).toHaveLength(0);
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

  test("clearDay clears the day's logs and events but keeps items", async () => {
    const { service } = await openService();
    await service.create(newItem({ title: "Keep me" }));
    await service.appendLog("a note");

    service.clearDay();

    expect(await service.list()).toHaveLength(1);
    // Both day-scoped streams are gone (PLAN-FILE-STORAGE Phase 5).
    const tl = await service.timeline();
    expect(tl).toHaveLength(0);
  });
});
