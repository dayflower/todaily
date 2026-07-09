// ItemService unit tests (Phase 4 #6): the whole point of the split is that the
// vault-independent core can be exercised with no FileStore and no filesystem —
// just the shared StoreState and a spy `persist`. Cross-cutting behavior (EOD
// file mirroring, archive restore, Wiki page IO) is covered by service.test.ts /
// service.endOfDay.test.ts against the full facade.

import { describe, expect, test } from "vitest";
import type { DailyTask, NewTodoItem } from "../../client/domain/types";
import { emptyBlob } from "./fileStore";
import { ItemService } from "./itemService";
import { makeStoreState, type StoreState } from "./storeState";

// Build an ItemService over a fresh in-memory state with a `persist` spy — no
// FileStore, no temp dir, no fs at all.
function open(): { svc: ItemService; state: StoreState; saves: () => number } {
  const state = makeStoreState(emptyBlob());
  let saves = 0;
  const svc = new ItemService(state, () => {
    saves += 1;
  });
  return { svc, state, saves: () => saves };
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

describe("ItemService (vault-independent core)", () => {
  test("create mints id + timestamps, logs a milestone, and persists", async () => {
    const { svc, saves } = open();
    const created = await svc.create(newItem({ title: "Hello" }));
    expect(created.id).toBeTruthy();
    expect(created.createdAt).toBe(created.updatedAt);
    expect(saves()).toBe(1);
    const tl = await svc.timeline();
    expect(tl.some((e) => e.kind === "system")).toBe(true);
  });

  test("update rejects an unknown id (absence policy: updates throw)", async () => {
    const { svc } = open();
    await expect(svc.update("nope", { title: "x" })).rejects.toThrow();
  });

  test("remove of an unknown id is an idempotent no-op (no throw, no persist)", async () => {
    const { svc, saves } = open();
    await expect(svc.remove("nope")).resolves.toBeUndefined();
    expect(saves()).toBe(0);
  });

  test("waiting status stamps waitingSince and clearing it resets", async () => {
    const { svc } = open();
    const it = await svc.create(newItem({ status: "waiting" }));
    expect(it.waitingSince).toBeTruthy();
    const back = await svc.update(it.id, { status: "ongoing" });
    expect(back.waitingSince).toBeNull();
  });

  test("done status stamps completedAt; reopening clears, re-completing re-stamps", async () => {
    const { svc } = open();
    const it = await svc.create(newItem({ status: "doing" }));
    expect(it.completedAt).toBeNull();
    const done = await svc.update(it.id, { status: "done" });
    expect(done.completedAt).toBeTruthy();
    // An unrelated edit while done must NOT move the completion time.
    const renamed = await svc.update(it.id, { title: "renamed" });
    expect(renamed.completedAt).toBe(done.completedAt);
    // Reopening clears it; re-completing stamps a fresh time.
    const reopened = await svc.update(it.id, { status: "doing" });
    expect(reopened.completedAt).toBeNull();
    const redone = await svc.update(it.id, { status: "done" });
    expect(redone.completedAt).toBeTruthy();
  });

  test("end-of-day undo round-trips the day's streams", async () => {
    const { svc } = open();
    const note = await svc.appendLog("a thought");
    // Simulate the pipeline's pre-clear snapshot + clear.
    svc.captureUndoSnapshot();
    svc.clearDay();
    expect((await svc.timeline()).length).toBe(0);
    expect(svc.canUndoEndOfDay()).toBe(true);

    expect(await svc.undoEndOfDay()).toBe(true);
    const restored = await svc.timeline();
    expect(restored.some((e) => e.id === note.id)).toBe(true);
    expect(svc.canUndoEndOfDay()).toBe(false);
  });

  test("searchTag matches in-memory sources and folds in the wiki hits", async () => {
    const { svc } = open();
    await svc.create(newItem({ title: "Tagged", tags: ["Focus"] }));
    await svc.addDailyTasks(["Standup"]);
    await svc.appendLog("inline #focus tag");
    const wiki = [
      { name: "Notes", updatedAt: "2026-06-14T00:00:00.000Z", starred: false },
    ];

    // Case-insensitive across items + log notes; the wiki refs pass through.
    const res = svc.searchTag("focus", wiki);
    expect(res.items).toHaveLength(1);
    expect(res.notes).toHaveLength(1);
    expect(res.wiki).toEqual(wiki);
  });

  test("searchTag includes Cold items — cold is an ordinary active horizon", async () => {
    const { svc } = open();
    await svc.create(
      newItem({ title: "Chilled", horizon: "cold", tags: ["x"] }),
    );
    const res = svc.searchTag("x", []);
    expect(res.items.map((i) => i.title)).toEqual(["Chilled"]);
  });

  test("listTags aggregates in-memory + extra tag lists, sorted, counted once", async () => {
    const { svc } = open();
    await svc.create(newItem({ title: "A", tags: ["alpha", "Beta"] }));
    await svc.create(newItem({ title: "B", tags: ["beta"] }));
    const tags = svc.listTags([["gamma"]]);
    const byKey = Object.fromEntries(tags.map((t) => [t.tag.toLowerCase(), t]));
    expect(byKey.beta.count).toBe(2); // merged case-insensitively
    expect(byKey.alpha.count).toBe(1);
    expect(byKey.gamma.count).toBe(1); // from the extra (wiki) list
    expect(tags.map((t) => t.tag.toLowerCase())).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
  });

  test("updateDailyTask records a daily task.done milestone exactly once", async () => {
    const { svc } = open();
    const [m] = await svc.addDailyTasks(["Sync"]);
    await markDone(svc, m, true);
    await markDone(svc, m, false);
    await markDone(svc, m, true);
    const dones = (await svc.timeline()).filter(
      (e) => e.kind === "system" && e.type === "daily-task.done",
    );
    expect(dones).toHaveLength(1);
  });
});

async function markDone(
  svc: ItemService,
  m: DailyTask,
  done: boolean,
): Promise<void> {
  await svc.updateDailyTask(m.id, { done });
}
