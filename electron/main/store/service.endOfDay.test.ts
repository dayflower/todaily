import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { NewItem } from "../../../client/domain/types";
import { readArchivedIndex } from "./archivedIndex";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";
import { Vault } from "./vault";

async function openService(): Promise<{ service: TodoService; vault: Vault }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-eod-"));
  const vault = new Vault(join(dir, "vault"));
  const service = await TodoService.open(
    new FileStore(join(dir, "data.json"), 1),
    vault,
  );
  return { service, vault };
}

const newItem = (over: Partial<NewItem> = {}): NewItem => ({
  title: "New",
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
  ...over,
});

describe("TodoService.endOfDay (file-tree pipeline)", () => {
  test("the four steps: mirror, daily log, archive, clear", async () => {
    const { service, vault } = await openService();
    const done = await service.create(
      newItem({ title: "Finished", status: "done" }),
    );
    await service.create(newItem({ title: "Active" }));
    await service.appendLog("a note for today");

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");

    // Step 3: the done item is archived (gone from JSON, present in the index).
    expect((await service.list()).map((i) => i.title)).toEqual(["Active"]);
    const refs = await readArchivedIndex(vault);
    expect(refs.map((r) => r.id)).toEqual([done.id]);
    expect(summary.archivedCount).toBe(1);

    // Step 1: per-item files exist for the active (mirrored) + done (archived).
    expect(summary.itemFileCount).toBe(2);
    const archivedFile = await readFile(vault.resolve(refs[0].path), "utf8");
    expect(archivedFile).toContain("horizon: archived");

    // Step 2: a daily log was written under daily/YYYYMM/.
    const dailyDir = vault.dailyDir(new Date());
    const dailyFiles = await readdir(dailyDir);
    expect(dailyFiles).toHaveLength(1);
    const daily = await readFile(join(dailyDir, dailyFiles[0]), "utf8");
    expect(daily).toContain("a note for today");

    // Step 4: the day's logs + events are cleared.
    expect(await service.timeline()).toHaveLength(0);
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
    const { service, vault } = await openService();
    await service.saveDailyNotes("Today's reflection.");

    await service.endOfDay();

    const dailyDir = vault.dailyDir(new Date());
    const daily = await readFile(
      join(dailyDir, (await readdir(dailyDir))[0]),
      "utf8",
    );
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

  test("undoEndOfDay restores the day's logs / meetings / notes (but not archived items)", async () => {
    const { service, vault } = await openService();
    const done = await service.create(
      newItem({ title: "Finished", status: "done" }),
    );
    await service.appendLog("a note for today");
    await service.addMeetings(["Standup"]);
    await service.saveDailyNotes("Today's reflection.");

    await service.endOfDay();
    // Cleared by EOD.
    expect(await service.timeline()).toHaveLength(0);
    expect(await service.listMeetings()).toHaveLength(0);
    expect(await service.getDailyNotes()).toBe("");

    expect(service.canUndoEndOfDay()).toBe(true);
    expect(await service.undoEndOfDay()).toBe(true);

    // The day's streams are back…
    expect(
      (await service.timeline()).some(
        (e) => e.kind === "user" && e.body === "a note for today",
      ),
    ).toBe(true);
    expect((await service.listMeetings()).map((m) => m.title)).toEqual([
      "Standup",
    ]);
    expect(await service.getDailyNotes()).toBe("Today's reflection.");
    // …but the archived item stays archived (undo never un-archives).
    expect((await service.list()).map((i) => i.title)).toEqual([]);
    expect((await readArchivedIndex(vault)).map((r) => r.id)).toEqual([
      done.id,
    ]);
    expect(service.canUndoEndOfDay()).toBe(false);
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
      e.kind === "user" ? [e.body] : [],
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
    expect(service.canUndoEndOfDay()).toBe(false);
    expect(await service.undoEndOfDay()).toBe(false);
  });

  test("re-running EOD with no activity writes an empty daily log and clears nothing extra", async () => {
    const { service, vault } = await openService();
    await service.endOfDay(); // first run (no items)
    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary");
    expect(summary.archivedCount).toBe(0);
    const dailyDir = vault.dailyDir(new Date());
    const daily = await readFile(
      join(dailyDir, (await readdir(dailyDir))[0]),
      "utf8",
    );
    expect(daily).toContain("_No activity._");
  });
});
