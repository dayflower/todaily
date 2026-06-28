import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { NewTodoItem } from "../../client/domain/types";
import { readArchivedIndex } from "./archivedIndex";
import { type Blobs, FsBlobs } from "./blobs";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";
import { Vault } from "./vault";

async function openService(): Promise<{
  service: TodoService;
  blobs: FsBlobs;
  vault: Vault;
}> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-eod-"));
  const vault = new Vault();
  const dataBlobs = new FsBlobs(dir);
  const vaultBlobs = new FsBlobs(join(dir, "vault"));
  const service = await TodoService.open(
    new FileStore(dataBlobs, "data.json", 1),
    vault,
    vaultBlobs,
  );
  return { service, blobs: vaultBlobs, vault };
}

// Read the single daily-log file written under daily/YYYYMM/ for `day`.
async function readDaily(
  blobs: Blobs,
  vault: Vault,
  day: Date,
): Promise<string> {
  const [entry] = await blobs.list(`${vault.dailyDir(day)}/`);
  const body = entry ? await blobs.read(entry.key) : null;
  if (body === null) throw new Error("expected a daily-log file");
  return body;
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

describe("TodoService.endOfDay (file-tree pipeline)", () => {
  test("the four steps: mirror, daily log, archive, clear", async () => {
    const { service, blobs, vault } = await openService();
    const done = await service.create(
      newItem({ title: "Finished", status: "done" }),
    );
    await service.create(newItem({ title: "Active" }));
    await service.appendLog("a note for today");

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");

    // Step 3: the done item is archived (gone from JSON, present in the index).
    expect((await service.list()).map((i) => i.title)).toEqual(["Active"]);
    const refs = await readArchivedIndex(blobs, vault);
    expect(refs.map((r) => r.id)).toEqual([done.id]);
    expect(summary.archivedCount).toBe(1);

    // Step 1: per-item files exist for the active (mirrored) + done (archived).
    expect(summary.itemFileCount).toBe(2);
    const archivedFile = await blobs.read(refs[0].path);
    expect(archivedFile).toContain("horizon: archived");

    // Step 2: a daily log was written under daily/YYYYMM/.
    const daily = await readDaily(blobs, vault, new Date());
    expect(daily).toContain("a note for today");

    // Step 4: the day's logs + events are cleared.
    expect(await service.timeline()).toHaveLength(0);
  });

  test("a done Cold item archives like any other active horizon (SPEC#status-and-horizon)", async () => {
    const { service } = await openService();
    const done = await service.create(
      newItem({ title: "Cold + done", status: "done", horizon: "cold" }),
    );
    await service.create(newItem({ title: "Cold + open", horizon: "cold" }));

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");

    // The done cold item archives (gone from JSON); the open cold item stays.
    expect(summary.archivedCount).toBe(1);
    const remaining = await service.list();
    expect(remaining.map((i) => i.id)).not.toContain(done.id);
    expect(remaining.map((i) => i.title)).toEqual(["Cold + open"]);
  });

  test("a done child is NOT archived on its own — only top-level items are", async () => {
    const { service } = await openService();
    const parent = await service.create(newItem({ title: "Parent" }));
    await service.create(
      newItem({ title: "Done child", status: "done", parentId: parent.id }),
    );

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");

    // The parent is still active, so neither it nor its done child is archived —
    // the accomplishment stays visible on the board.
    expect(summary.archivedCount).toBe(0);
    expect((await service.list()).map((i) => i.title).sort()).toEqual([
      "Done child",
      "Parent",
    ]);
  });

  test("a done top-level item archives together with ALL its children", async () => {
    const { service, blobs, vault } = await openService();
    const parent = await service.create(
      newItem({ title: "Parent", status: "done" }),
    );
    const doneChild = await service.create(
      newItem({ title: "Done child", status: "done", parentId: parent.id }),
    );
    // An unfinished child is still retired with the (done) parent.
    const openChild = await service.create(
      newItem({ title: "Open child", status: "doing", parentId: parent.id }),
    );

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");

    expect(summary.archivedCount).toBe(3);
    expect(await service.list()).toEqual([]);
    const archivedIds = (await readArchivedIndex(blobs, vault))
      .map((r) => r.id)
      .sort();
    expect(archivedIds).toEqual([parent.id, doneChild.id, openChild.id].sort());
  });

  test("mirrors only items changed today (plus done), not untouched ones", async () => {
    const { service } = await openService();
    // An item created (and so 'changed') today.
    await service.create(newItem({ title: "Touched" }));

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    // One mirrored file (the touched, non-done item); no archiving.
    expect(summary.itemFileCount).toBe(1);
    expect(summary.archivedCount).toBe(0);
  });

  test("exports the daily notes as lede prose, then clears them", async () => {
    const { service, blobs, vault } = await openService();
    await service.saveDailyNotes("Today's reflection.");

    await service.endOfDay();

    const daily = await readDaily(blobs, vault, new Date());
    // The prose lands before the auto-generated ## Created section.
    expect(daily).toContain("Today's reflection.");
    expect(daily.indexOf("Today's reflection.")).toBeLessThan(
      daily.indexOf("## Created"),
    );
    // …and the day-scoped notes are cleared.
    expect(await service.getDailyNotes()).toBe("");
  });

  test("restoring an archived item surfaces an item.restored milestone", async () => {
    const { service } = await openService();
    const done = await service.create(
      newItem({ title: "Revive me", status: "done" }),
    );
    await service.endOfDay(); // archives the done item and clears the day's logs
    expect(await service.timeline()).toHaveLength(0);

    const restored = await service.restore(done.id);
    expect(restored.horizon).toBe("someday");
    expect(restored.archivedAt).toBeNull();
    // It is back in the active list…
    expect((await service.list()).map((i) => i.title)).toEqual(["Revive me"]);
    // …and the restore is recorded as a curated milestone.
    const tl = await service.timeline();
    const system = tl.find((e) => e.kind === "system");
    expect(system?.kind === "system" && system).toMatchObject({
      type: "item.restored",
      message: "Restored task 'Revive me' to Someday",
      link: { kind: "item", id: done.id },
    });
  });

  test("undoEndOfDay restores the day's logs / dailyTasks / notes (but not archived items)", async () => {
    const { service, blobs, vault } = await openService();
    const done = await service.create(
      newItem({ title: "Finished", status: "done" }),
    );
    await service.appendLog("a note for today");
    await service.addDailyTasks(["Standup"]);
    await service.saveDailyNotes("Today's reflection.");

    await service.endOfDay();
    // Cleared by EOD.
    expect(await service.timeline()).toHaveLength(0);
    expect(await service.listDailyTasks()).toHaveLength(0);
    expect(await service.getDailyNotes()).toBe("");

    expect((await service.getSessionState()).canUndoEndOfDay).toBe(true);
    expect(await service.undoEndOfDay()).toBe(true);

    // The day's streams are back…
    expect(
      (await service.timeline()).some(
        (e) => e.kind === "activity" && e.body === "a note for today",
      ),
    ).toBe(true);
    expect((await service.listDailyTasks()).map((m) => m.title)).toEqual([
      "Standup",
    ]);
    expect(await service.getDailyNotes()).toBe("Today's reflection.");
    // …but the archived item stays archived (undo never un-archives).
    expect((await service.list()).map((i) => i.title)).toEqual([]);
    expect((await readArchivedIndex(blobs, vault)).map((r) => r.id)).toEqual([
      done.id,
    ]);
    expect((await service.getSessionState()).canUndoEndOfDay).toBe(false);
  });

  test("undoEndOfDay returns false with no snapshot, and merges activity added after EOD", async () => {
    const { service } = await openService();
    // Nothing has run yet → nothing to undo.
    expect(await service.undoEndOfDay()).toBe(false);

    await service.appendLog("before EOD");
    await service.endOfDay();
    // The user starts a new day's note before changing their mind.
    await service.appendLog("after EOD");

    expect(await service.undoEndOfDay()).toBe(true);
    const bodies = (await service.timeline()).flatMap((e) =>
      e.kind === "activity" ? [e.body] : [],
    );
    // Both the restored and the post-EOD note survive (merge-back).
    expect(bodies).toContain("before EOD");
    expect(bodies).toContain("after EOD");
    // The snapshot is consumed — a second undo is a no-op.
    expect(await service.undoEndOfDay()).toBe(false);
  });

  test("an empty-day EOD leaves nothing to undo", async () => {
    const { service } = await openService();
    await service.endOfDay();
    expect((await service.getSessionState()).canUndoEndOfDay).toBe(false);
    expect(await service.undoEndOfDay()).toBe(false);
  });

  test("the first mutation auto-starts the session; EOD tears it down", async () => {
    const { service } = await openService();
    expect((await service.getSessionState()).startedAt).toBeNull();

    await service.create(newItem({ title: "Hello" }));
    const started = (await service.getSessionState()).startedAt;
    expect(started).not.toBeNull();

    await service.endOfDay();
    const after = await service.getSessionState();
    expect(after.startedAt).toBeNull();
    expect(after.lastSessionDay).not.toBeNull();
  });

  test("startDay-only (zero activity) EOD still tears the session down", async () => {
    const { service } = await openService();
    const started = await service.startDay();
    expect(started).not.toBeNull();
    // No items / logs / dailyTasks — only a session. EOD must still clear it
    // (the clearDay early-return guard includes sessionStartedAt).
    await service.endOfDay();
    expect((await service.getSessionState()).startedAt).toBeNull();
  });

  test("ExportSummary.workedMinutes is derived from the session start", async () => {
    const { service } = await openService();
    await service.appendLog("a note");
    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    // A session was running, so worked time is a number (≥ 0), not null.
    expect(typeof summary.workedMinutes).toBe("number");
    expect(summary.workedMinutes).toBeGreaterThanOrEqual(0);
  });

  test("a title-only edit in a later session is mirrored (session-based, not calendar)", async () => {
    const { service, blobs, vault } = await openService();
    // Session 1: create an item, then end the day (clears the session).
    const created = await service.create(newItem({ title: "Carryover" }));
    await service.endOfDay();
    expect((await service.getSessionState()).startedAt).toBeNull();

    // Session 2: edit only the title (no curated system entry for a rename), so
    // it is absent from `touchedToday` — `updatedAt >= startedAt` must catch it.
    await service.update(created.id, { title: "Renamed" });
    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    expect(summary.itemFileCount).toBe(1);
    // The mirrored file reflects the rename.
    const monthDir = vault.itemMonthDir({ ...created, title: "Renamed" });
    const keys = (await blobs.list(`${monthDir}/`)).map((e) => e.key);
    expect(keys.some((k) => k.includes("Renamed"))).toBe(true);
  });

  test("ExportSummary carries the day's done-today stats", async () => {
    const { service } = await openService();
    // Two tasks finished today (one of them via a status update), one still open.
    await service.create(newItem({ title: "Born done", status: "done" }));
    const wip = await service.create(newItem({ title: "Worked then done" }));
    await service.update(wip.id, { status: "done" });
    await service.create(newItem({ title: "Still open", status: "doing" }));
    // A dailyTask checked off + a fresh wiki page authored today.
    const [dailyTask] = await service.addDailyTasks(["Standup"]);
    await service.updateDailyTask(dailyTask.id, { done: true });
    await service.saveWiki({
      name: "Design notes",
      body: "x",
      tags: [],
      logs: [],
    });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    expect(summary.doneTaskCount).toBe(2);
    expect(summary.doneDailyTaskCount).toBe(1);
    expect(summary.createdWikiTitles).toEqual(["Design notes"]);
    // Longest-open task completed today — both were created moments ago, so the
    // span is present (0 whole days) and names one of the finished tasks.
    expect(summary.longestDone).not.toBeNull();
    expect(summary.longestDone?.days).toBeGreaterThanOrEqual(0);
    expect(["Born done", "Worked then done"]).toContain(
      summary.longestDone?.title,
    );
  });

  test("re-running EOD with no activity writes an empty daily log and clears nothing extra", async () => {
    const { service, blobs, vault } = await openService();
    await service.endOfDay(); // first run (no items)
    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    expect(summary.archivedCount).toBe(0);
    const daily = await readDaily(blobs, vault, new Date());
    expect(daily).toContain("_No activity._");
  });
});
