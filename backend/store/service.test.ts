import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { NewTodoItem } from "../../client/domain/types";
import { FsBlobs } from "./blobs";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";

async function openService(): Promise<{
  service: TodoService;
  blobs: FsBlobs;
}> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-service-"));
  const blobs = new FsBlobs(dir);
  const service = await TodoService.open(new FileStore(blobs, "data.json", 1));
  return { service, blobs };
}

const newItem = (over: Partial<NewTodoItem> = {}): NewTodoItem => ({
  title: "New",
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
  ...over,
});

describe("TodoService", () => {
  test("create mints id + timestamps and surfaces a created milestone", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Hello" }));
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBe(created.updatedAt);
    const tl = await service.timeline();
    const ev = tl.find((e) => e.kind === "system");
    expect(ev?.kind === "system" && ev.message).toBe(
      "Created task 'Hello' in Today",
    );
  });

  test("data survives a restart (flush, then reopen the same file)", async () => {
    const { service, blobs } = await openService();
    await service.create(newItem({ title: "Persisted" }));
    await service.flush();

    const reopened = await TodoService.open(
      new FileStore(blobs, "data.json", 1),
    );
    const items = await reopened.list();
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Persisted");
  });

  test("only milestone changes surface as curated system entries", async () => {
    const { service } = await openService();
    const created = await service.create(newItem({ title: "Task" }));
    // A pure non-milestone edit (rename) surfaces nothing new…
    await service.update(created.id, {
      title: "Renamed",
    });
    let tl = await service.timeline();
    expect(tl.filter((e) => e.kind === "system")).toHaveLength(1); // just `created`
    // …a status change surfaces an `item.status` entry…
    await service.update(created.id, { status: "ongoing" });
    tl = await service.timeline();
    let messages = tl
      .filter((e) => e.kind === "system")
      .map((e) => (e.kind === "system" ? e.message : ""));
    expect(messages).toContain(
      "Changed task 'Renamed' status to Ongoing (was Inbox)",
    );
    // …and → done surfaces the distinct `item.done` entry.
    await service.update(created.id, { status: "done" });
    tl = await service.timeline();
    messages = tl
      .filter((e) => e.kind === "system")
      .map((e) => (e.kind === "system" ? e.message : ""));
    expect(messages).toContain("Marked task 'Renamed' as Done (was Ongoing)");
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
    const { service, blobs } = await openService();
    const entry = await service.appendLog("hello");
    expect(entry.kind === "activity" && entry.editedAt).toBeNull();
    await service.editLog(entry.id, "hello again");
    await service.flush();

    // The note survives a restart.
    const reopened = await TodoService.open(
      new FileStore(blobs, "data.json", 1),
    );
    let tl = await reopened.timeline();
    const note = tl.find((e) => e.kind === "activity");
    expect(note?.kind === "activity" && note.body).toBe("hello again");

    await reopened.removeLog(entry.id);
    tl = await reopened.timeline();
    expect(tl.some((e) => e.kind === "activity")).toBe(false);
  });

  test("note replies CRUD and persist across a restart", async () => {
    const { service, blobs } = await openService();
    const note = await service.appendLog("parent");
    const withReply = await service.appendLogReply(note.id, "a reply");
    const replyId =
      withReply.kind === "activity" ? withReply.replies[0].id : "";
    expect(replyId).toBeTruthy();
    await service.editLogReply(note.id, replyId, "edited reply");
    await service.flush();

    // The reply survives a restart.
    const reopened = await TodoService.open(
      new FileStore(blobs, "data.json", 1),
    );
    let parent = (await reopened.timeline()).find((e) => e.id === note.id);
    expect(parent?.kind === "activity" && parent.replies[0].body).toBe(
      "edited reply",
    );

    await reopened.removeLogReply(note.id, replyId);
    parent = (await reopened.timeline()).find((e) => e.id === note.id);
    expect(parent?.kind === "activity" && parent.replies).toHaveLength(0);
  });

  test("reply mutations reject a system / unknown parent", async () => {
    const { service } = await openService();
    await service.create(newItem({ title: "Task" }));
    const sys = (await service.timeline()).find((e) => e.kind === "system");
    if (!sys) throw new Error("expected a system entry");
    await expect(service.appendLogReply(sys.id, "x")).rejects.toThrow();
    await expect(service.appendLogReply("nope", "x")).rejects.toThrow();
  });

  test("editLog rejects a system entry, but removeLog deletes it", async () => {
    const { service } = await openService();
    // A `create` mints an `item.created` system entry — editable: no, but it can
    // be deleted from the timeline (SPEC#timeline).
    await service.create(newItem({ title: "Task" }));
    const sys = (await service.timeline()).find((e) => e.kind === "system");
    expect(sys).toBeDefined();
    if (!sys) throw new Error("expected a system entry");

    // System entries stay immutable as to editing.
    await expect(service.editLog(sys.id, "tampered")).rejects.toThrow();
    // removeLog drops the system entry from the day-scoped timeline.
    await service.removeLog(sys.id);
    expect((await service.timeline()).some((e) => e.id === sys.id)).toBe(false);
  });

  test("timeline interleaves a note and a curated system entry in time order", async () => {
    const { service } = await openService();
    await service.create(newItem({ title: "Buy milk" }));
    await service.appendLog("a thought");

    const tl = await service.timeline();
    expect(tl.map((e) => e.kind)).toContain("system");
    expect(tl.map((e) => e.kind)).toContain("activity");
    const ats = tl.map((e) => e.createdAt);
    expect([...ats].sort()).toEqual(ats);
  });

  test("EOD (no vault) clears the day's logs and events but keeps items", async () => {
    const { service } = await openService();
    await service.create(newItem({ title: "Keep me" }));
    await service.appendLog("a note");

    // No vault → EOD takes the clearDay-only path (no file export).
    expect(await service.endOfDay()).toBeNull();

    expect(await service.list()).toHaveLength(1);
    // Both day-scoped streams are gone.
    const tl = await service.timeline();
    expect(tl).toHaveLength(0);
  });

  test("getDailyNotes / saveDailyNotes round-trip and persist across a restart", async () => {
    const { service, blobs } = await openService();
    expect(await service.getDailyNotes()).toBe("");

    const saved = await service.saveDailyNotes("today's reflections");
    expect(saved).toBe("today's reflections");
    expect(await service.getDailyNotes()).toBe("today's reflections");
    await service.flush();

    const reopened = await TodoService.open(
      new FileStore(blobs, "data.json", 1),
    );
    expect(await reopened.getDailyNotes()).toBe("today's reflections");
  });

  test("EOD (no vault) also resets the daily notes (day-scoped)", async () => {
    const { service } = await openService();
    await service.saveDailyNotes("some prose");

    expect(await service.endOfDay()).toBeNull();

    expect(await service.getDailyNotes()).toBe("");
  });
});
