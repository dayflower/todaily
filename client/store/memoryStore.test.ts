import { describe, expect, test } from "vitest";
import type { NewTodoItem, TodoItem } from "../domain/types";
import { MemoryStore } from "./memoryStore";

function makeSeed(): TodoItem[] {
  const base = (over: Partial<TodoItem>): TodoItem => ({
    id: "x",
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
  return [
    base({ id: "a" }),
    base({ id: "b" }),
    base({ id: "a1", parentId: "a" }),
    base({ id: "c" }),
  ];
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

describe("MemoryStore", () => {
  test("list returns a defensive copy (callers can't mutate internals)", async () => {
    const store = new MemoryStore(makeSeed());
    const first = await store.list();
    first[0].title = "mutated";
    const second = await store.list();
    expect(second[0].title).toBe("T");
  });

  test("create mints id + timestamps and surfaces a created milestone", async () => {
    const store = new MemoryStore([]);
    const created = await store.create(newItem({ title: "Hello" }));
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBe(created.updatedAt);
    expect(await store.list()).toHaveLength(1);
    const tl = await store.timeline();
    const ev = tl.find((e) => e.kind === "system");
    expect(ev?.kind === "system" && ev.message).toBe(
      "Created task 'Hello' in Today",
    );
  });

  test("update returns the authoritative item and bumps updatedAt", async () => {
    const store = new MemoryStore(makeSeed());
    const updated = await store.update("a", { title: "Renamed" });
    expect(updated.title).toBe("Renamed");
    expect(updated.id).toBe("a");
    expect(updated.createdAt).toBe("2026-01-01T00:00:00Z");
    expect(updated.updatedAt).not.toBe("2026-01-01T00:00:00Z");
  });

  test("update rejects an unknown id (so the renderer can roll back)", async () => {
    const store = new MemoryStore([]);
    await expect(store.update("nope", { title: "x" })).rejects.toThrow();
  });

  test("moving into the archived horizon stamps archivedAt", async () => {
    const store = new MemoryStore(makeSeed());
    const archived = await store.update("a", { horizon: "archived" });
    expect(archived.archivedAt).toBe(archived.updatedAt);
    const restored = await store.update("a", { horizon: "today" });
    expect(restored.archivedAt).toBeNull();
  });

  test("an explicit archivedAt in the patch is respected", async () => {
    const store = new MemoryStore(makeSeed());
    const at = "2025-12-31T00:00:00Z";
    const updated = await store.update("a", {
      horizon: "archived",
      archivedAt: at,
    });
    expect(updated.archivedAt).toBe(at);
  });

  test("remove cascades to sub-todos and surfaces deleted milestones", async () => {
    const store = new MemoryStore(makeSeed());
    await store.remove("a"); // has child a1
    const ids = (await store.list()).map((i) => i.id);
    expect(ids).not.toContain("a");
    expect(ids).not.toContain("a1");
    const tl = await store.timeline();
    const deleted = tl.filter(
      (e) => e.kind === "system" && e.type === "item.deleted",
    );
    expect(deleted).toHaveLength(2);
  });

  test("reorder reorders top-level items, keeping children adjacent", async () => {
    const store = new MemoryStore(makeSeed());
    await store.reorder(["c", "b", "a"]);
    const ids = (await store.list()).map((i) => i.id);
    // a's child a1 stays right after a; ids absent from the order trail behind.
    expect(ids).toEqual(["c", "b", "a", "a1"]);
  });

  test("reorder ranks subitems too, so siblings can be reordered", async () => {
    const base = (over: Partial<TodoItem>): TodoItem => ({
      ...makeSeed()[0],
      ...over,
    });
    const store = new MemoryStore([
      base({ id: "a" }),
      base({ id: "a1", parentId: "a" }),
      base({ id: "a2", parentId: "a" }),
      base({ id: "a3", parentId: "a" }),
      base({ id: "b" }),
    ]);
    // Move a3 ahead of a1 while leaving the top-level order alone.
    await store.reorder(["a", "a3", "a1", "a2", "b"]);
    const ids = (await store.list()).map((i) => i.id);
    expect(ids).toEqual(["a", "a3", "a1", "a2", "b"]);
  });

  test("appendLog / editLog / removeLog CRUD a note", async () => {
    const store = new MemoryStore([]);
    const entry = await store.appendLog("hello");
    expect(entry.id).toBeTruthy();
    expect(entry.kind === "activity" && entry.editedAt).toBeNull();

    const edited = await store.editLog(entry.id, "hello again");
    expect(edited.kind === "activity" && edited.body).toBe("hello again");
    expect(edited.kind === "activity" && edited.editedAt).not.toBeNull();

    await store.removeLog(entry.id);
    const tl = await store.timeline();
    expect(tl.some((e) => e.kind === "activity")).toBe(false);
  });

  test("editLog rejects an unknown id", async () => {
    const store = new MemoryStore([]);
    await expect(store.editLog("nope", "x")).rejects.toThrow();
  });

  test("appendLogReply / editLogReply / removeLogReply CRUD a note reply", async () => {
    const store = new MemoryStore([]);
    const note = await store.appendLog("parent note");

    const withReply = await store.appendLogReply(note.id, "a reply");
    expect(withReply.kind === "activity" && withReply.replies).toHaveLength(1);
    const reply =
      withReply.kind === "activity"
        ? withReply.replies[0]
        : { id: "", body: "" };
    expect(reply.body).toBe("a reply");
    expect(reply.id).toBeTruthy();

    const edited = await store.editLogReply(note.id, reply.id, "edited reply");
    expect(edited.kind === "activity" && edited.replies[0].body).toBe(
      "edited reply",
    );

    await store.removeLogReply(note.id, reply.id);
    const tl = await store.timeline();
    const parent = tl.find((e) => e.id === note.id);
    expect(parent?.kind === "activity" && parent.replies).toHaveLength(0);
  });

  test("appendLogReply rejects a system / unknown parent", async () => {
    const store = new MemoryStore([]);
    await expect(store.appendLogReply("nope", "x")).rejects.toThrow();
  });

  test("setLogImportant toggles a note's favorite mark", async () => {
    const store = new MemoryStore([]);
    const entry = await store.appendLog("important note");
    expect(entry.kind === "activity" && entry.important).toBeFalsy();

    const marked = await store.setLogImportant(entry.id, true);
    expect(marked.kind === "activity" && marked.important).toBe(true);

    const unmarked = await store.setLogImportant(entry.id, false);
    expect(unmarked.kind === "activity" && unmarked.important).toBe(false);
  });

  test("setLogImportant rejects an unknown id", async () => {
    const store = new MemoryStore([]);
    await expect(store.setLogImportant("nope", true)).rejects.toThrow();
  });

  test("setLogReplyImportant toggles a reply's favorite mark", async () => {
    const store = new MemoryStore([]);
    const note = await store.appendLog("parent note");
    const withReply = await store.appendLogReply(note.id, "a reply");
    const replyId =
      withReply.kind === "activity" ? withReply.replies[0].id : "";

    const marked = await store.setLogReplyImportant(note.id, replyId, true);
    expect(marked.kind === "activity" && marked.replies[0].important).toBe(
      true,
    );

    const unmarked = await store.setLogReplyImportant(note.id, replyId, false);
    expect(unmarked.kind === "activity" && unmarked.replies[0].important).toBe(
      false,
    );
  });

  test("timeline interleaves a note and a curated created event in time order", async () => {
    const store = new MemoryStore([]);
    // A `create` produces a curated `created` event; a note is its own stream.
    await store.create(newItem({ title: "Buy milk" }));
    await store.appendLog("a thought");

    const tl = await store.timeline();
    const kinds = tl.map((e) => e.kind);
    expect(kinds).toContain("system");
    expect(kinds).toContain("activity");
    // Ascending by time: the created system entry came first.
    const ats = tl.map((e) => e.createdAt);
    expect([...ats].sort()).toEqual(ats);
  });

  test("endOfDay clears the day's logs and events but keeps items", async () => {
    const store = new MemoryStore([]);
    await store.create(newItem({ title: "Keep me" }));
    await store.appendLog("a note");

    const summary = await store.endOfDay();
    expect(summary).toBeNull(); // no filesystem in memory mode

    expect(await store.list()).toHaveLength(1);
    const tl = await store.timeline();
    // Both streams are day-scoped and cleared at EOD.
    expect(tl).toHaveLength(0);
  });

  test("getDailyNotes / saveDailyNotes round-trip (parity with TodoService)", async () => {
    const store = new MemoryStore([]);
    expect(await store.getDailyNotes()).toBe("");

    const saved = await store.saveDailyNotes("today's reflections");
    expect(saved).toBe("today's reflections");
    expect(await store.getDailyNotes()).toBe("today's reflections");
  });

  test("endOfDay clears the day's notes (day-scoped)", async () => {
    const store = new MemoryStore([]);
    await store.saveDailyNotes("some prose");

    await store.endOfDay();

    expect(await store.getDailyNotes()).toBe("");
  });

  // --- Working-day session — parity with TodoService ---------

  test("the first mutation auto-starts the session", async () => {
    const store = new MemoryStore([]);
    expect((await store.getSessionState()).startedAt).toBeNull();
    await store.create(newItem({ title: "Hello" }));
    expect((await store.getSessionState()).startedAt).not.toBeNull();
  });

  test("startDay opens a session and is a no-op while one is running", async () => {
    const store = new MemoryStore([]);
    const first = await store.startDay();
    expect(first).not.toBeNull();
    // A second call keeps the same start (no-op).
    expect(await store.startDay()).toBe(first);
  });

  test("endOfDay tears the session down and records the finalized day", async () => {
    const store = new MemoryStore([]);
    await store.appendLog("a note");
    expect((await store.getSessionState()).startedAt).not.toBeNull();

    await store.endOfDay();

    const state = await store.getSessionState();
    expect(state.startedAt).toBeNull();
    expect(state.lastSessionDay).not.toBeNull();
  });

  test("dailyLogExists is always false in memory mode", async () => {
    const store = new MemoryStore([]);
    expect(await store.dailyLogExists()).toBe(false);
  });

  describe("searchTag (cross-cutting tag search)", () => {
    test("collects matches across items, dailyTasks, wiki, and notes", async () => {
      const store = new MemoryStore([]);
      await store.create(newItem({ title: "Tagged task", tags: ["foo"] }));
      await store.create(newItem({ title: "Other task", tags: ["bar"] }));
      await store.addDailyTasks(["Standup"]);
      const [m] = await store.listDailyTasks();
      await store.updateDailyTask(m.id, { tags: ["foo"] });
      await store.saveWiki({
        name: "Foo notes",
        body: "x",
        tags: ["foo"],
        logs: [],
      });
      await store.saveWiki({
        name: "Bar notes",
        body: "x",
        tags: ["bar"],
        logs: [],
      });
      await store.appendLog("working on #foo today");
      await store.appendLog("an untagged note");

      const res = await store.searchTag("foo");
      expect(res.items.map((i) => i.title)).toEqual(["Tagged task"]);
      expect(res.dailyTasks.map((x) => x.title)).toEqual(["Standup"]);
      expect(res.wiki.map((w) => w.name)).toEqual(["Foo notes"]);
      expect(res.notes.map((n) => n.body)).toEqual(["working on #foo today"]);
    });

    test("is case-insensitive and returns empty groups when nothing matches", async () => {
      const store = new MemoryStore([]);
      await store.create(newItem({ title: "Mixed", tags: ["Foo"] }));
      const hit = await store.searchTag("foo");
      expect(hit.items.map((i) => i.title)).toEqual(["Mixed"]);

      const miss = await store.searchTag("nope");
      expect(miss).toEqual({ items: [], dailyTasks: [], wiki: [], notes: [] });
    });

    test("note matching honors the C# boundary (does not match inline non-tags)", async () => {
      const store = new MemoryStore([]);
      await store.appendLog("I love C# code");
      const res = await store.searchTag("c");
      expect(res.notes).toEqual([]);
    });
  });

  describe("listTags (cross-cutting tag index)", () => {
    test("counts each entity once per tag across items, dailyTasks, wiki, notes", async () => {
      const store = new MemoryStore([]);
      await store.create(newItem({ tags: ["foo", "bar"] }));
      await store.create(newItem({ tags: ["foo"] }));
      await store.addDailyTasks(["Standup"]);
      const [m] = await store.listDailyTasks();
      await store.updateDailyTask(m.id, { tags: ["foo"] });
      await store.saveWiki({
        name: "Page",
        body: "x",
        tags: ["bar"],
        logs: [],
      });
      await store.appendLog("ship #foo and #foo again");

      const tags = await store.listTags();
      const byTag = Object.fromEntries(tags.map((t) => [t.tag, t.count]));
      // foo: 2 items + 1 dailyTask + 1 note (deduped within the note) = 4
      expect(byTag.foo).toBe(4);
      // bar: 1 item + 1 wiki page = 2
      expect(byTag.bar).toBe(2);
    });

    test("merges tags case-insensitively, keeping the first-seen casing", async () => {
      const store = new MemoryStore([]);
      await store.create(newItem({ tags: ["Foo"] }));
      await store.create(newItem({ tags: ["foo"] }));
      const tags = await store.listTags();
      expect(tags).toHaveLength(1);
      expect(tags[0]).toEqual({ tag: "Foo", count: 2 });
    });

    test("empty when nothing is tagged", async () => {
      const store = new MemoryStore([]);
      await store.create(newItem({ tags: [] }));
      expect(await store.listTags()).toEqual([]);
    });
  });
});
