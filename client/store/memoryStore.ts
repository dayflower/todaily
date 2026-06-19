// In-memory TodoStore — temporary.
//
// Holds the blob in memory, seeded from client/mock/data.ts, runs the shared
// `curatedSystemEntries` on every write, and resolves immediately. This lets
// App.tsx move onto the async TodoStore interface before any of Electron exists,
// so the renderer is Electron-ready: swapping this for IpcStore in selectStore()
// is the only renderer-facing change left (SPEC#storage). Becomes test-only later.

import {
  commandRanEntry,
  curatedSystemEntries,
  meetingDoneEntry,
  meetingTagsEntry,
  tagsChanged,
  toItemSystemEntry,
  wikiCreatedEntry,
  wikiDeletedEntry,
  wikiTagsEntry,
} from "../domain/events";
import { bodyHasTag, bodyTags } from "../domain/parseMessage";
import { buildTimeline } from "../domain/timeline";
import type {
  ActivityLogEntry,
  LogEntry,
  MeetingItem,
  TaskItem,
  WikiPage,
} from "../domain/types";
import { clone, localDayKey, now } from "../domain/util";
import { newString } from "../lib/hqid7";
import { seedItems } from "../mock/data";
import type {
  AppSettings,
  ArchivedRef,
  CommandRunResult,
  ExportSummary,
  NewTaskItem,
  SessionState,
  SlashCommand,
  TagCount,
  TagSearchResult,
  TodoClient,
  WikiRef,
} from "./types";

export class MemoryStore implements TodoClient {
  private items: TaskItem[];
  // The unified, day-scoped activity log: one append-ordered array of `user`
  // notes + `system` milestone lines, mirroring TodoService.
  private logs: LogEntry[] = [];
  // The day-scoped Meetings list (right-pane), mirroring TodoService.
  private meetings: MeetingItem[] = [];
  // The day's free-form Markdown document, mirroring TodoService.
  private notes = "";
  // Working-day session, mirroring TodoService: when the current
  // session started, and the day the last EOD finalized (in-memory only).
  private sessionStartedAt: string | null = null;
  private lastSessionDay: string | null = null;
  // Undo-end-of-day snapshot (session-only), mirroring TodoService.
  private undoSnapshot: {
    logs: LogEntry[];
    meetings: MeetingItem[];
    notes: string;
  } | null = null;
  // Standalone Wiki pages, keyed by name (SPEC#wiki). In-memory only — no vault,
  // so no file; the filename-is-identity model still holds in spirit.
  private wikis = new Map<string, WikiPage>();
  // Per-page last-write time (the file-backed store reads mtime; in memory there
  // is none, so track it here to back `listWiki`'s `updatedAt`).
  private wikiUpdatedAt = new Map<string, string>();

  constructor(seed: TaskItem[] = seedItems) {
    this.items = clone(seed);
  }

  // Lazily open the working-day session on the first day-scoped mutation
  // mirroring TodoService.ensureSession.
  private ensureSession(at: string): void {
    if (this.sessionStartedAt === null) this.sessionStartedAt = at;
  }

  async list(): Promise<TaskItem[]> {
    return clone(this.items);
  }

  async get(id: string): Promise<TaskItem | null> {
    const it = this.items.find((x) => x.id === id);
    return it ? clone(it) : null;
  }

  async create(input: NewTaskItem): Promise<TaskItem> {
    const at = now();
    this.ensureSession(at);
    const item: TaskItem = {
      ...clone(input),
      id: newString(),
      createdAt: at,
      updatedAt: at,
    };
    // A task born in `waiting` starts its waiting clock now (mirrors `update`).
    if (item.status === "waiting" && !item.waitingSince) item.waitingSince = at;
    // A task born `done` records its completion now (mirrors `update`).
    if (item.status === "done" && !item.completedAt) item.completedAt = at;
    // A task born `dropped` records when it was dropped now (mirrors `update`).
    if (item.status === "dropped" && !item.droppedAt) item.droppedAt = at;
    this.items.push(item);
    // Dual-write the curated milestones (mirrors the main service — SPEC#timeline):
    // full entries to the Timeline, lighter twins to the item's durable `logs[]`.
    const sys = curatedSystemEntries(null, item, at);
    this.logs.push(...sys);
    item.logs.push(...sys.map(toItemSystemEntry));
    return clone(item);
  }

  async update(id: string, patch: Partial<TaskItem>): Promise<TaskItem> {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error(`MemoryStore.update: unknown item ${id}`);
    const prev = this.items[idx];
    const at = now();
    this.ensureSession(at);
    // id/createdAt are store-owned and never patched; updatedAt is stamped here.
    const next: TaskItem = {
      ...prev,
      ...clone(patch),
      id: prev.id,
      createdAt: prev.createdAt,
      updatedAt: at,
    };
    // Stamp/clear `archivedAt` on horizon transitions into/out of `archived`,
    // unless the caller set it explicitly (SPEC#status-and-horizon). The Phase 4 main service
    // mirrors this so behavior matches across modes.
    if (!("archivedAt" in patch)) {
      if (next.horizon === "archived" && prev.horizon !== "archived")
        next.archivedAt = at;
      else if (next.horizon !== "archived" && prev.horizon === "archived")
        next.archivedAt = null;
    }
    // Stamp/clear `waitingSince` on status transitions into/out of `waiting`,
    // unless the caller set it explicitly — so editing other fields while waiting
    // does not reset the waiting clock (mirrors `archivedAt` above).
    if (!("waitingSince" in patch)) {
      if (next.status === "waiting" && prev.status !== "waiting")
        next.waitingSince = at;
      else if (next.status !== "waiting" && prev.status === "waiting")
        next.waitingSince = null;
    }
    // Stamp/clear `completedAt` on status transitions into/out of `done`, unless
    // the caller set it explicitly — so editing a done item's other fields does
    // not move its completion time (mirrors `waitingSince`). Reopening clears it,
    // and re-completing re-stamps, so it always tracks the latest completion.
    if (!("completedAt" in patch)) {
      if (next.status === "done" && prev.status !== "done")
        next.completedAt = at;
      else if (next.status !== "done" && prev.status === "done")
        next.completedAt = null;
    }
    // Stamp/clear `droppedAt` on status transitions into/out of `dropped`, unless
    // the caller set it explicitly (mirrors `completedAt`).
    if (!("droppedAt" in patch)) {
      if (next.status === "dropped" && prev.status !== "dropped")
        next.droppedAt = at;
      else if (next.status !== "dropped" && prev.status === "dropped")
        next.droppedAt = null;
    }
    this.items[idx] = next;
    const sys = curatedSystemEntries(prev, next, at);
    this.logs.push(...sys);
    next.logs.push(...sys.map(toItemSystemEntry));
    return clone(next);
  }

  // Cascades to sub-todos (single-level), logging a `deleted` entry for each.
  async remove(id: string): Promise<void> {
    const at = now();
    const removed = this.items.filter((x) => x.id === id || x.parentId === id);
    if (removed.length === 0) return;
    this.ensureSession(at);
    this.items = this.items.filter((x) => x.id !== id && x.parentId !== id);
    for (const it of removed)
      this.logs.push(...curatedSystemEntries(it, null, at));
  }

  // Reorder top-level items to match `orderedIds`, keeping each parent's
  // children adjacent. Ids absent from `orderedIds` keep their relative order
  // at the end (Array.sort is stable).
  async reorder(orderedIds: string[]): Promise<void> {
    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    const children = new Map<string, TaskItem[]>();
    for (const it of this.items) {
      if (!it.parentId) continue;
      const arr = children.get(it.parentId) ?? [];
      arr.push(it);
      children.set(it.parentId, arr);
    }
    const top = this.items
      .filter((it) => !it.parentId)
      .sort(
        (a, b) =>
          (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
    const out: TaskItem[] = [];
    for (const parent of top) {
      out.push(parent);
      for (const c of children.get(parent.id) ?? []) out.push(c);
    }
    // Surface any orphaned children (parent missing) so nothing is dropped.
    for (const it of this.items) if (!out.includes(it)) out.push(it);
    this.items = out;
  }

  // --- Activity log (SPEC#timeline / SPEC#timeline) — parity with
  // TodoService. One unified `logs[]`: `user` notes here, `system` milestone
  // lines appended by the mutation methods; system entries are immutable.

  async timeline(): Promise<LogEntry[]> {
    return buildTimeline(this.logs);
  }

  async appendLog(body: string): Promise<LogEntry> {
    const at = now();
    this.ensureSession(at);
    const entry: LogEntry = {
      kind: "activity",
      id: newString(),
      body,
      createdAt: at,
      editedAt: null,
      deletedAt: null,
      replies: [],
    };
    this.logs.push(entry);
    return clone(entry);
  }

  // Append a standalone `command.run` system line (SPEC#commands), parity with
  // TodoService.
  async logCommandRun(message: string): Promise<void> {
    const at = now();
    this.ensureSession(at);
    this.logs.push(commandRanEntry(message, at));
  }

  // Edit a user note; system entries are immutable (rejected).
  async editLog(id: string, body: string): Promise<LogEntry> {
    const entry = this.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`MemoryStore.editLog: unknown user log ${id}`);
    entry.body = body;
    entry.editedAt = now();
    return clone(entry);
  }

  // Physical delete for the first cut (SPEC#non-goals); only `user` entries removable.
  async removeLog(id: string): Promise<void> {
    this.logs = this.logs.filter(
      (l) => !(l.id === id && l.kind === "activity"),
    );
  }

  // One-level note replies (parity with TodoService). Replies hang only off
  // user notes; a system / missing id is rejected. `replies` is defaulted for
  // entries that predate the field.
  private userNote(id: string): ActivityLogEntry {
    const entry = this.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`MemoryStore: unknown user log ${id}`);
    if (!entry.replies) entry.replies = [];
    return entry;
  }

  async appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    const parent = this.userNote(parentId);
    parent.replies.push({ id: newString(), body, createdAt: now() });
    return clone(parent);
  }

  async editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry> {
    const parent = this.userNote(parentId);
    const reply = parent.replies.find((r) => r.id === replyId);
    if (!reply)
      throw new Error(`MemoryStore.editLogReply: unknown reply ${replyId}`);
    reply.body = body;
    return clone(parent);
  }

  async removeLogReply(parentId: string, replyId: string): Promise<void> {
    const parent = this.userNote(parentId);
    parent.replies = parent.replies.filter((r) => r.id !== replyId);
  }

  // --- Meetings (right-pane Meetings list) — parity with TodoService -------

  async listMeetings(): Promise<MeetingItem[]> {
    return clone(this.meetings);
  }

  async getMeeting(id: string): Promise<MeetingItem | null> {
    const m = this.meetings.find((x) => x.id === id);
    return m ? clone(m) : null;
  }

  // Append new meetings from the popover's titles (see TodoService.addMeetings).
  async addMeetings(titles: string[]): Promise<MeetingItem[]> {
    const at = now();
    if (titles.length > 0) this.ensureSession(at);
    for (const title of titles) {
      this.meetings.push({
        id: newString(),
        title,
        done: false,
        completedAt: null,
        notes: "",
        starred: false,
        tags: [],
        logs: [],
        createdAt: at,
        updatedAt: at,
      });
    }
    return clone(this.meetings);
  }

  async updateMeeting(
    id: string,
    patch: Partial<MeetingItem>,
  ): Promise<MeetingItem> {
    const idx = this.meetings.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error(`MemoryStore.updateMeeting: unknown ${id}`);
    const prev = this.meetings[idx];
    const at = now();
    this.ensureSession(at);
    const next: MeetingItem = {
      ...prev,
      ...clone(patch),
      id: prev.id,
      createdAt: prev.createdAt,
      updatedAt: at,
    };
    // Append-once `meeting.done` system entry (parity with TodoService): on the
    // first false→true completion (guarded by `completedAt == null`), stamp
    // `completedAt` and append one immutable system line. Never cleared; never
    // re-fired by unchecking/re-checking.
    if (next.done && !prev.done && next.completedAt == null) {
      next.completedAt = at;
      const done = meetingDoneEntry(next, at);
      this.logs.push(done);
      next.logs.push(toItemSystemEntry(done));
    }
    // A tag-set change is a milestone too (parity with TodoService): dual-write it.
    if (tagsChanged(prev.tags, next.tags)) {
      const tags = meetingTagsEntry(next, next.tags, at);
      this.logs.push(tags);
      next.logs.push(toItemSystemEntry(tags));
    }
    this.meetings[idx] = next;
    return clone(next);
  }

  async removeMeeting(id: string): Promise<void> {
    this.meetings = this.meetings.filter((m) => m.id !== id);
  }

  // Reorder meetings to match `orderedIds`; ids absent from `orderedIds` keep
  // their relative order at the end (Array.sort is stable). Meetings are flat,
  // so there is no child-adjacency to preserve (cf. `reorder` for tasks).
  async reorderMeetings(orderedIds: string[]): Promise<void> {
    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    this.meetings = [...this.meetings].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }

  // Archived items live in the Markdown file tree;
  // the in-memory store has no vault, so it has nothing to list / read / restore.
  async archivedRefs(): Promise<ArchivedRef[]> {
    return [];
  }
  async getArchived(_id: string): Promise<TaskItem | null> {
    return null;
  }
  async restore(_id: string): Promise<TaskItem> {
    throw new Error("MemoryStore.restore: no vault in memory mode");
  }

  // Settings (Phase 5.1) — no filesystem, so no configurable vault root, but the
  // renderer-owned preferences (e.g. `enterToSend`) round-trip in memory.
  private settings: AppSettings = { vaultRoot: null, enterToSend: true };
  async getSettings(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async setVaultRoot(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = { ...this.settings, ...patch, vaultRoot: null };
    return { ...this.settings };
  }
  // No filesystem in memory mode, so there's no commands directory to pick.
  async setCommandsDir(): Promise<AppSettings> {
    return { ...this.settings };
  }

  // Slash commands (SPEC#commands) need a filesystem + child processes, neither
  // of which exists here — so there are no commands to list, and running one
  // reports the mode can't.
  async listCommands(): Promise<SlashCommand[]> {
    return [];
  }
  async runCommand(_name: string, _args: string[]): Promise<CommandRunResult> {
    return {
      ok: false,
      output: null,
      error: "Commands are not available in this mode.",
      stderr: null,
    };
  }

  // Standalone Wiki pages (SPEC#wiki) — kept in memory (no vault), mirroring the
  // file-backed TodoService (body + tags + comments).
  async getWiki(name: string): Promise<WikiPage | null> {
    const page = this.wikis.get(name);
    return page === undefined ? null : clone(page);
  }
  async saveWiki(page: WikiPage): Promise<WikiPage> {
    // Log a `wiki.created` milestone the first time a page is saved (parity with
    // TodoService, which guards on the file not yet existing). On a later save,
    // a tag-set change dual-writes a `wiki.tags` milestone: the lighter twin is
    // embedded in the page's own `logs[]`, the full entry goes to the Timeline.
    const prev = this.wikis.get(page.name);
    const existed = prev !== undefined;
    let toStore = page;
    if (existed && tagsChanged(prev.tags, page.tags)) {
      const at = now();
      this.ensureSession(at);
      const tagEntry = wikiTagsEntry(page.name, page.tags, at);
      this.logs.push(tagEntry);
      toStore = { ...page, logs: [...page.logs, toItemSystemEntry(tagEntry)] };
    }
    this.wikis.set(page.name, clone(toStore));
    this.wikiUpdatedAt.set(page.name, now());
    if (!existed) {
      const at = now();
      this.ensureSession(at);
      this.logs.push(wikiCreatedEntry(page.name, at));
    }
    return clone(toStore);
  }
  async listWiki(): Promise<WikiRef[]> {
    return [...this.wikis.keys()].map((name) => ({
      name,
      updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
    }));
  }

  // Cross-cutting tag search (parity with TodoService) — everything is already
  // in memory here (items / meetings / logs / wiki pages), so no file scan.
  async searchTag(tag: string): Promise<TagSearchResult> {
    const want = tag.toLowerCase();
    const hasTag = (tags: string[]) =>
      tags.some((t) => t.toLowerCase() === want);
    return {
      items: this.items.filter((it) => hasTag(it.tags)).map(clone),
      meetings: this.meetings.filter((m) => hasTag(m.tags)).map(clone),
      notes: this.logs
        .filter(
          (l): l is ActivityLogEntry =>
            l.kind === "activity" && bodyHasTag(l.body, tag),
        )
        .map(clone),
      wiki: [...this.wikis.entries()]
        .filter(([, page]) => hasTag(page.tags))
        .map(([name]) => ({
          name,
          updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
        })),
    };
  }

  // Every distinct tag with its count (parity with TodoService) — all sources
  // are in memory here, so no file scan.
  async listTags(): Promise<TagCount[]> {
    const counts = new Map<string, TagCount>();
    const add = (tags: string[]) => {
      const seen = new Set<string>();
      for (const t of tags) {
        const key = t.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const cur = counts.get(key);
        if (cur) cur.count++;
        else counts.set(key, { tag: t, count: 1 });
      }
    };
    for (const it of this.items) add(it.tags);
    for (const m of this.meetings) add(m.tags);
    for (const l of this.logs) if (l.kind === "activity") add(bodyTags(l.body));
    for (const page of this.wikis.values()) add(page.tags);
    return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
  }

  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    if (page.name !== from && this.wikis.has(page.name))
      throw new Error("wiki-rename-conflict");
    this.wikis.delete(from);
    this.wikiUpdatedAt.delete(from);
    this.wikis.set(page.name, clone(page));
    this.wikiUpdatedAt.set(page.name, now());
    return clone(page);
  }
  async removeWiki(name: string): Promise<void> {
    // Log a `wiki.deleted` milestone only when the page existed (parity with
    // TodoService, which guards on the file existing).
    const existed = this.wikis.has(name);
    this.wikis.delete(name);
    this.wikiUpdatedAt.delete(name);
    if (existed) {
      const at = now();
      this.ensureSession(at);
      this.logs.push(wikiDeletedEntry(name, at));
    }
  }

  // Daily notes (day-scoped free-form document) — parity with
  // TodoService. One Markdown string, edited as a whole; cleared at end-of-day.
  async getDailyNotes(): Promise<string> {
    return this.notes;
  }
  async saveDailyNotes(body: string): Promise<string> {
    this.ensureSession(now());
    this.notes = body;
    return this.notes;
  }

  // Working-day session — parity with TodoService. No filesystem,
  // so `dailyLogExists` is always false and `workedMinutes` stays null.
  async startDay(): Promise<string | null> {
    if (this.sessionStartedAt === null) {
      this.sessionStartedAt = now();
      // Retire the post-EOD undo affordance on a fresh day (mirrors
      // TodoService.startDay) so `canUndoEndOfDay` clears and the greeting
      // card closes.
      this.undoSnapshot = null;
    }
    return this.sessionStartedAt;
  }
  async getSessionState(): Promise<SessionState> {
    return {
      startedAt: this.sessionStartedAt,
      canUndoEndOfDay: this.undoSnapshot !== null,
      lastSessionDay: this.lastSessionDay,
    };
  }
  async dailyLogExists(): Promise<boolean> {
    return false;
  }

  // Clear the day's activity log (user + system entries) AND meetings (both
  // day-scoped — the blob only holds the current day's). No filesystem to
  // export to, so the daily-Markdown file is skipped and
  // this resolves to `null` (SPEC#storage) — but the day's streams are still cleared.
  async endOfDay(): Promise<ExportSummary | null> {
    // Snapshot the day's streams before clearing, so `undoEndOfDay` can restore
    // them (session-only, mirroring TodoService). Skip the snapshot for an empty
    // day — nothing to put back.
    this.undoSnapshot =
      this.logs.length === 0 && this.meetings.length === 0 && this.notes === ""
        ? null
        : {
            logs: clone(this.logs),
            meetings: clone(this.meetings),
            notes: this.notes,
          };
    // Record the finalized working day, then tear the session down.
    this.lastSessionDay = localDayKey(
      this.sessionStartedAt ? new Date(this.sessionStartedAt) : new Date(),
    );
    this.logs = [];
    this.meetings = [];
    this.notes = "";
    this.sessionStartedAt = null;
    return null;
  }

  // Restore the day's streams from the snapshot (merge-back, mirroring
  // TodoService.undoEndOfDay). Returns false when there is nothing to undo.
  async undoEndOfDay(): Promise<boolean> {
    const snap = this.undoSnapshot;
    if (!snap) return false;
    const seenLogs = new Set(snap.logs.map((l) => l.id));
    this.logs = [
      ...clone(snap.logs),
      ...this.logs.filter((l) => !seenLogs.has(l.id)),
    ];
    const seenMeetings = new Set(snap.meetings.map((m) => m.id));
    this.meetings = [
      ...clone(snap.meetings),
      ...this.meetings.filter((m) => !seenMeetings.has(m.id)),
    ];
    this.notes =
      this.notes && snap.notes
        ? `${snap.notes}\n\n${this.notes}`
        : this.notes || snap.notes;
    this.undoSnapshot = null;
    return true;
  }

  // Nothing mutates this store from the outside, so there is nothing to notify.
  subscribe(_onChange: () => void): () => void {
    return () => {};
  }
  // No global hotkey without the Electron main process — nothing to subscribe to.
  onFocusCapture(_onCapture: () => void): () => void {
    return () => {};
  }
}
