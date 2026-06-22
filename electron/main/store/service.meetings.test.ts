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
  const dir = await mkdtemp(join(tmpdir(), "todaily-meetings-"));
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
    await service.updateMeeting(standup.id, { notes: "agenda notes" });

    const after = await service.addMeetings(["Retro"]);
    expect(after.map((m) => m.title)).toEqual(["Standup", "Retro"]);
    // The pre-existing row keeps its id and its notes.
    expect(after[0].id).toBe(standup.id);
    expect(after[0].notes).toBe("agenda notes");
  });

  test("updateMeeting edits the title / done / notes, keeping id + createdAt", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    const renamed = await service.updateMeeting(m.id, { title: "Daily sync" });
    expect(renamed.title).toBe("Daily sync");
    const done = await service.updateMeeting(m.id, { done: true });
    expect(done.done).toBe(true);
    const noted = await service.updateMeeting(m.id, { notes: "decided X" });
    expect(noted.notes).toBe("decided X");
    expect(noted.id).toBe(m.id);
    expect(noted.createdAt).toBe(m.createdAt);
  });

  test("removeMeeting deletes one meeting", async () => {
    const { service } = await openService();
    const [a, b] = await service.addMeetings(["A", "B"]);
    await service.removeMeeting(a.id);
    expect((await service.listMeetings()).map((m) => m.id)).toEqual([b.id]);
  });

  test("reorderMeetings sorts the list to match the given id order", async () => {
    const { service } = await openService();
    const [a, b, c] = await service.addMeetings(["A", "B", "C"]);
    await service.reorderMeetings([c.id, a.id, b.id]);
    expect((await service.listMeetings()).map((m) => m.title)).toEqual([
      "C",
      "A",
      "B",
    ]);
  });

  test("reorderMeetings keeps ids absent from the order at the end", async () => {
    const { service } = await openService();
    const [, b] = await service.addMeetings(["A", "B", "C"]);
    // Only b is named — a and c keep their relative order behind it.
    await service.reorderMeetings([b.id]);
    expect((await service.listMeetings()).map((m) => m.title)).toEqual([
      "B",
      "A",
      "C",
    ]);
  });

  test("checking done stamps completedAt and appends an immutable system entry", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    expect(m.completedAt).toBeNull();

    const done = await service.updateMeeting(m.id, { done: true });
    expect(done.completedAt).not.toBeNull();

    const timeline = await service.timeline();
    const sys = timeline.find(
      (e) => e.kind === "system" && e.type === "meeting.done",
    );
    expect(sys).toBeDefined();
    if (sys?.kind === "system") {
      expect(sys.link).toEqual({ kind: "meeting", id: m.id });
      expect(sys.message).toBe("Completed meeting 'Standup'");
    }
  });

  test("meeting.done is append-once: unchecking/re-checking keeps one entry, never clears completedAt", async () => {
    const { service } = await openService();
    const [m] = await service.addMeetings(["Standup"]);

    const done = await service.updateMeeting(m.id, { done: true });
    const completedAt = done.completedAt;
    expect(completedAt).not.toBeNull();
    const isMeetingDone = (e: { kind: string; type?: string }) =>
      e.kind === "system" && e.type === "meeting.done";
    expect((await service.timeline()).filter(isMeetingDone)).toHaveLength(1);

    // Unchecking keeps the (immutable) entry AND keeps `completedAt` set.
    const reopened = await service.updateMeeting(m.id, { done: false });
    expect(reopened.completedAt).toBe(completedAt);
    expect((await service.timeline()).filter(isMeetingDone)).toHaveLength(1);

    // Re-checking does not append a second entry (append-once).
    const rechecked = await service.updateMeeting(m.id, { done: true });
    expect(rechecked.completedAt).toBe(completedAt);
    expect((await service.timeline()).filter(isMeetingDone)).toHaveLength(1);
  });

  test("end-of-day mirrors meetings to files and clears the list", async () => {
    const { service, blobs, vault } = await openService();
    const [m] = await service.addMeetings(["Standup"]);
    await service.updateMeeting(m.id, { notes: "shipped the release" });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");
    expect(summary.meetingCount).toBe(1);

    // A per-meeting file exists under meeting/YYYYMM/ with the notes.
    const file = await readOnlyFile(blobs, vault.meetingMonthDir(m));
    expect(file).toContain("title: Standup");
    expect(file).toContain("shipped the release");

    // The day's list is cleared.
    expect(await service.listMeetings()).toEqual([]);

    // The daily log links the meeting.
    const daily = await readOnlyFile(blobs, vault.dailyDir(new Date()));
    expect(daily).toContain("## Meetings");
    expect(daily).toContain("Standup");
  });

  test("end-of-day skips writing a file for meetings with no notes/comments", async () => {
    const { service, blobs, vault } = await openService();
    const [empty, noted] = await service.addMeetings(["Empty", "Noted"]);
    // `empty` stays a bare title (done alone doesn't make content); `noted` gets a body.
    await service.updateMeeting(empty.id, { done: true });
    await service.updateMeeting(noted.id, { notes: "agenda" });

    const summary = await service.endOfDay();
    if (!summary) throw new Error("expected a summary with a vault");
    // Only the meeting with content is mirrored to a file.
    expect(summary.meetingCount).toBe(1);

    expect(await readOnlyFile(blobs, vault.meetingMonthDir(noted))).toContain(
      "title: Noted",
    );
  });
});
