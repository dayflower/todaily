import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { type Blobs, FsBlobs } from "./blobs";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";
import { Vault } from "./vault";

async function openService(): Promise<{
  service: TodoService;
  blobs: FsBlobs;
  vault: Vault;
}> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-dailyTasks-"));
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

// Read the single file written under a vault key prefix (e.g. a month dir).
async function readOnlyFile(blobs: Blobs, prefix: string): Promise<string> {
  const entries = await blobs.list(`${prefix}/`);
  expect(entries).toHaveLength(1);
  const body = await blobs.read(entries[0].key);
  if (body === null) throw new Error("expected a file");
  return body;
}

describe("TodoService dailyTasks", () => {
  test("addDailyTasks appends one not-done dailyTask per title", async () => {
    const { service } = await openService();
    const created = await service.addDailyTasks(["Standup", "Design review"]);
    expect(created.map((m) => m.title)).toEqual(["Standup", "Design review"]);
    expect(created.every((m) => m.done === false)).toBe(true);
    expect(created[0].id).not.toBe(created[1].id);
    expect(await service.listDailyTasks()).toHaveLength(2);
  });

  test("addDailyTasks appends to the existing list (existing rows untouched)", async () => {
    const { service } = await openService();
    const [standup] = await service.addDailyTasks(["Standup"]);
    await service.updateDailyTask(standup.id, { notes: "agenda notes" });

    const after = await service.addDailyTasks(["Retro"]);
    expect(after.map((m) => m.title)).toEqual(["Standup", "Retro"]);
    // The pre-existing row keeps its id and its notes.
    expect(after[0].id).toBe(standup.id);
    expect(after[0].notes).toBe("agenda notes");
  });

  test("updateDailyTask edits the title / done / notes, keeping id + createdAt", async () => {
    const { service } = await openService();
    const [m] = await service.addDailyTasks(["Standup"]);
    const renamed = await service.updateDailyTask(m.id, {
      title: "Daily sync",
    });
    expect(renamed.title).toBe("Daily sync");
    const done = await service.updateDailyTask(m.id, { done: true });
    expect(done.done).toBe(true);
    const noted = await service.updateDailyTask(m.id, { notes: "decided X" });
    expect(noted.notes).toBe("decided X");
    expect(noted.id).toBe(m.id);
    expect(noted.createdAt).toBe(m.createdAt);
  });

  test("removeDailyTask deletes one dailyTask", async () => {
    const { service } = await openService();
    const [a, b] = await service.addDailyTasks(["A", "B"]);
    await service.removeDailyTask(a.id);
    expect((await service.listDailyTasks()).map((m) => m.id)).toEqual([b.id]);
  });

  test("reorderDailyTasks sorts the list to match the given id order", async () => {
    const { service } = await openService();
    const [a, b, c] = await service.addDailyTasks(["A", "B", "C"]);
    await service.reorderDailyTasks([c.id, a.id, b.id]);
    expect((await service.listDailyTasks()).map((m) => m.title)).toEqual([
      "C",
      "A",
      "B",
    ]);
  });

  test("reorderDailyTasks keeps ids absent from the order at the end", async () => {
    const { service } = await openService();
    const [, b] = await service.addDailyTasks(["A", "B", "C"]);
    // Only b is named — a and c keep their relative order behind it.
    await service.reorderDailyTasks([b.id]);
    expect((await service.listDailyTasks()).map((m) => m.title)).toEqual([
      "B",
      "A",
      "C",
    ]);
  });

  test("checking done stamps completedAt and appends an immutable system entry", async () => {
    const { service } = await openService();
    const [m] = await service.addDailyTasks(["Standup"]);
    expect(m.completedAt).toBeNull();

    const done = await service.updateDailyTask(m.id, { done: true });
    expect(done.completedAt).not.toBeNull();

    const timeline = await service.timeline();
    const sys = timeline.find(
      (e) => e.kind === "system" && e.type === "daily-task.done",
    );
    expect(sys).toBeDefined();
    if (sys?.kind === "system") {
      expect(sys.link).toEqual({ kind: "daily-task", id: m.id });
      expect(sys.message).toBe("Completed daily task 'Standup'");
    }
  });

  test("dailyTask.done is append-once: unchecking/re-checking keeps one entry, never clears completedAt", async () => {
    const { service } = await openService();
    const [m] = await service.addDailyTasks(["Standup"]);

    const done = await service.updateDailyTask(m.id, { done: true });
    const completedAt = done.completedAt;
    expect(completedAt).not.toBeNull();
    const isDailyTaskDone = (e: { kind: string; type?: string }) =>
      e.kind === "system" && e.type === "daily-task.done";
    expect((await service.timeline()).filter(isDailyTaskDone)).toHaveLength(1);

    // Unchecking keeps the (immutable) entry AND keeps `completedAt` set.
    const reopened = await service.updateDailyTask(m.id, { done: false });
    expect(reopened.completedAt).toBe(completedAt);
    expect((await service.timeline()).filter(isDailyTaskDone)).toHaveLength(1);

    // Re-checking does not append a second entry (append-once).
    const rechecked = await service.updateDailyTask(m.id, { done: true });
    expect(rechecked.completedAt).toBe(completedAt);
    expect((await service.timeline()).filter(isDailyTaskDone)).toHaveLength(1);
  });

  test("end-of-day inlines dailyTasks into the daily log and clears the list", async () => {
    const { service, blobs, vault } = await openService();
    const [m] = await service.addDailyTasks(["Standup"]);
    await service.updateDailyTask(m.id, {
      done: true,
      notes: "shipped the release",
    });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");
    // `dailyTaskCount` reports tasks that carried notes/comments (got a subsection).
    expect(summary.dailyTaskCount).toBe(1);

    // There are no per-daily-task files — the daily log is the only record.
    expect(await blobs.list("dailyTask/")).toEqual([]);

    // The day's list is cleared.
    expect(await service.listDailyTasks()).toEqual([]);

    // The daily log inlines the dailyTask: a checklist line + a `###` subsection.
    const daily = await readOnlyFile(blobs, vault.dailyDir(new Date()));
    expect(daily).toContain("## Daily tasks");
    expect(daily).toContain("- [x] Standup");
    expect(daily).toContain("### Standup");
    expect(daily).toContain("shipped the release");
  });

  test("end-of-day counts only dailyTasks with notes/comments as recorded content", async () => {
    const { service, blobs, vault } = await openService();
    const [empty, noted] = await service.addDailyTasks(["Empty", "Noted"]);
    // `empty` stays a bare title (done alone doesn't make content); `noted` gets a body.
    await service.updateDailyTask(empty.id, { done: true });
    await service.updateDailyTask(noted.id, { notes: "agenda" });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");
    // Both appear in the checklist, but only the one with content is counted.
    expect(summary.dailyTaskCount).toBe(1);

    const daily = await readOnlyFile(blobs, vault.dailyDir(new Date()));
    expect(daily).toContain("- [x] Empty");
    expect(daily).toContain("- [ ] Noted");
    expect(daily).toContain("### Noted");
    expect(daily).toContain("agenda");
    expect(daily).not.toContain("### Empty");
  });
});
