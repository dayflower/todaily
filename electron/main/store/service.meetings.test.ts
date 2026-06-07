import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";
import { Vault } from "./vault";

async function openService(): Promise<{ service: TodoService; vault: Vault }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-meetings-"));
  const vault = new Vault(join(dir, "vault"));
  const service = await TodoService.open(
    new FileStore(join(dir, "data.json"), 1),
    vault,
  );
  return { service, vault };
}

describe("TodoService meetings", () => {
  test("addMeetings appends one not-done meeting per title", async () => {
    const { service } = await openService();
    const created = await service.addMeetings(["Standup", "Design review"]);
    expect(created.map((m) => m.title)).toEqual(["Standup", "Design review"]);
    expect(created.every((m) => m.done === false)).toBe(true);
    expect(created[0].id).not.toBe(created[1].id);
    expect(await service.listMeetings()).toHaveLength(2);
  });

  test("addMeetings appends to the existing list (existing rows untouched)", async () => {
    const { service } = await openService();
    const [standup] = await service.addMeetings(["Standup"]);
    await service.updateMeeting(standup.id, { wiki: "agenda notes" });

    const after = await service.addMeetings(["Retro"]);
    expect(after.map((m) => m.title)).toEqual(["Standup", "Retro"]);
    // The pre-existing row keeps its id and its minutes.
    expect(after[0].id).toBe(standup.id);
    expect(after[0].wiki).toBe("agenda notes");
  });

  test("updateMeeting edits the title / done / minutes, keeping id + createdAt", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    const renamed = await service.updateMeeting(m.id, { title: "Daily sync" });
    expect(renamed.title).toBe("Daily sync");
    const done = await service.updateMeeting(m.id, { done: true });
    expect(done.done).toBe(true);
    const noted = await service.updateMeeting(m.id, { wiki: "decided X" });
    expect(noted.wiki).toBe("decided X");
    expect(noted.id).toBe(m.id);
    expect(noted.createdAt).toBe(m.createdAt);
  });

  test("removeMeeting deletes one meeting", async () => {
    const { service } = await openService();
    const [a, b] = await service.addMeetings(["A", "B"]);
    await service.removeMeeting(a.id);
    expect((await service.listMeetings()).map((m) => m.id)).toEqual([b.id]);
  });

  test("checking done stamps completedAt and surfaces a timeline system message", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    expect(m.completedAt).toBeNull();

    const done = await service.updateMeeting(m.id, { done: true });
    expect(done.completedAt).not.toBeNull();

    const timeline = await service.timeline();
    const sys = timeline.find((e) => e.kind === "meeting-event");
    expect(sys).toBeDefined();
    if (sys?.kind === "meeting-event") {
      expect(sys.meetingId).toBe(m.id);
      expect(sys.text).toBe("Completed meeting 'Standup'");
    }
  });

  test("un-checking done clears completedAt and drops the system message", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    await service.updateMeeting(m.id, { done: true });
    const reopened = await service.updateMeeting(m.id, { done: false });
    expect(reopened.completedAt).toBeNull();
    const timeline = await service.timeline();
    expect(timeline.some((e) => e.kind === "meeting-event")).toBe(false);
  });

  test("end-of-day mirrors meetings to files and clears the list", async () => {
    const { service, vault } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    await service.updateMeeting(m.id, { wiki: "shipped the release" });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");
    expect(summary.meetingCount).toBe(1);

    // A per-meeting file exists under meeting/YYYYMM/ with the minutes.
    const monthDir = vault.meetingMonthDir(m);
    const files = await readdir(monthDir);
    expect(files).toHaveLength(1);
    const file = await readFile(join(monthDir, files[0]), "utf8");
    expect(file).toContain("title: Standup");
    expect(file).toContain("shipped the release");

    // The day's list is cleared.
    expect(await service.listMeetings()).toEqual([]);

    // The daily log links the meeting.
    const dailyDir = vault.dailyDir(new Date());
    const daily = await readFile(
      join(dailyDir, (await readdir(dailyDir))[0]),
      "utf8",
    );
    expect(daily).toContain("## Meetings");
    expect(daily).toContain("Standup");
  });
});
