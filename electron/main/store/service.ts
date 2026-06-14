// The authoritative, persisted TodoStore for `ipc` mode (PLAN-ELECTRON Phase 4,
// SPEC §6). It runs in the Electron main process and is the single source of
// truth (SPEC §4.4): the renderer's IpcStore (Phase 5) round-trips here.
//
// Behavior intentionally mirrors client/store/memoryStore.ts — both run the same
// shared `curatedSystemEntries` (client/domain/events.ts), so "same behavior in
// every mode" holds. The extras here are: persistence (write-through to
// FileStore), the single-level parent guard enforced as the final authority (SPEC
// §3.4), the end-of-day file-tree pipeline, and the archived-item read/restore
// path (PLAN-FILE-STORAGE).

import { stat } from "node:fs/promises";
import {
  curatedSystemEntries,
  meetingDoneEntry,
  wikiCreatedEntry,
  wikiDeletedEntry,
} from "../../../client/domain/events";
import { meetingHasContent } from "../../../client/domain/meetingMarkdown";
import { bodyHasTag, bodyTags } from "../../../client/domain/parseMessage";
import { buildTimeline } from "../../../client/domain/timeline";
import type {
  ActivityLogEntry,
  LogEntry,
  MeetingItem,
  NewTaskItem,
  TaskItem,
  WikiPage,
} from "../../../client/domain/types";
import { clone, localDayKey, now } from "../../../client/domain/util";
import { newString } from "../../../client/lib/hqid7";
import type {
  ArchivedRef,
  ExportSummary,
  SessionState,
  TagCount,
  TagSearchResult,
  TodoStore,
  WikiRef,
} from "../../../client/store/types";
import { exportDailyLog } from "../export/dailyLog";
import {
  appendArchived,
  readArchivedIndex,
  removeArchived,
} from "./archivedIndex";
import type { FileStore, PersistedBlob } from "./fileStore";
import { statIfExists } from "./fsHelpers";
import { readItemFileByPath, writeItemFile } from "./itemFiles";
import { writeMeetingFile } from "./meetingFiles";
import type { Vault } from "./vault";
import {
  collectWikiTags,
  listWikiFiles,
  readWikiByName,
  removeWikiFile,
  renameWikiFile,
  searchWikiFilesByTag,
  writeWikiFile,
} from "./wikiFiles";

// The minimal index row for an archived item (PLAN-FILE-STORAGE §3.3). Falls
// back to `updatedAt` when an archived item has no `archivedAt` stamped.
function toArchivedRef(vault: Vault, item: TaskItem): ArchivedRef {
  return {
    id: item.id,
    title: item.title,
    archivedAt: item.archivedAt ?? item.updatedAt,
    path: vault.relative(vault.itemPath(item)),
  };
}

export class TodoService implements TodoStore {
  private items: TaskItem[];
  // The unified, day-scoped activity log (schema 5, PLAN-UNIFIED-LOG): one
  // append-ordered array holding both `user` notes and `system` milestone lines.
  // Mirrored to the daily file and cleared at end-of-day.
  private logs: LogEntry[];
  // The day-scoped Meetings list (schema 4). Mirrored to `meeting/YYYYMM/` files
  // and cleared at end-of-day, like `logs`.
  private meetings: MeetingItem[];
  // The day's free-form Markdown document (PLAN-DAILY-NOTES). Exported as lede
  // prose into the daily file and cleared at end-of-day, like `logs`.
  private notes: string;
  // When the current working-day session started (PLAN-WORKDAY): the working day
  // is derived from this (not `new Date()`), so end-of-day targets the session's
  // day even across midnight. Persisted (defended with `?? null`); set by the
  // first day-scoped mutation (`ensureSession`) or explicit `startDay`, cleared at
  // end-of-day.
  private sessionStartedAt: string | null;
  // The local `YYYY-MM-DD` finalized by the most recent end-of-day (in-memory
  // only — lost on relaunch, by design): used to disable a same-day `Start day`
  // until the working day has rolled over (PLAN-WORKDAY §4.1 / §9).
  private lastSessionDay: string | null = null;
  // Undo-end-of-day snapshot (session-only, in-memory): the day-scoped streams
  // (`logs` / `meetings` / `notes`) captured just before the most recent
  // `endOfDay` cleared them, so `undoEndOfDay` can put them back. NOT persisted
  // — it lives only for this process, holds only the last EOD, and is dropped
  // once consumed. Archived items are intentionally NOT snapshotted (undo never
  // un-archives — by design).
  private undoSnapshot: {
    logs: LogEntry[];
    meetings: MeetingItem[];
    notes: string;
  } | null = null;

  private constructor(
    private readonly file: FileStore,
    blob: PersistedBlob,
    // The Markdown file tree (PLAN-FILE-STORAGE). Optional so non-Electron
    // callers / tests that don't exercise the file tree can omit it; when null,
    // EOD file mirroring is skipped.
    private readonly vault: Vault | null = null,
  ) {
    this.items = blob.items;
    this.logs = blob.logs;
    this.meetings = blob.meetings;
    this.notes = blob.notes;
    // Defend a blob written before `sessionStartedAt` existed (no migration).
    this.sessionStartedAt = blob.sessionStartedAt ?? null;
  }

  // Load the persisted blob into a fresh service. The unified `logs[]` orders by
  // insertion + a stable sort, so no numeric ordinal seeding is needed
  // (PLAN-UNIFIED-LOG §1).
  static async open(file: FileStore, vault?: Vault): Promise<TodoService> {
    const blob = await file.load();
    return new TodoService(file, blob, vault ?? null);
  }

  // Schedule a debounced, atomic write-through of the current state.
  private persist(): void {
    this.file.save({
      items: this.items,
      logs: this.logs,
      meetings: this.meetings,
      notes: this.notes,
      sessionStartedAt: this.sessionStartedAt,
    });
  }

  // Lazily start the working-day session on the first day-scoped mutation
  // (PLAN-WORKDAY §2): so a user never has to press `Start day`. Piggybacks on
  // the caller's own `persist()` (it doesn't write on its own).
  private ensureSession(at: string): void {
    if (this.sessionStartedAt === null) this.sessionStartedAt = at;
  }

  // Reject a parent reference that would break the single-level rule (SPEC §3.4):
  // the target must exist, must not itself be a child, and `childId` (if it has
  // children of its own) must not become a child. `null` clears the parent.
  private guardParent(childId: string | null, parentId: string | null): void {
    if (parentId === null) return;
    if (parentId === childId) {
      throw new Error("TodoService: an item cannot be its own parent");
    }
    const parent = this.items.find((x) => x.id === parentId);
    if (!parent) {
      throw new Error(`TodoService: unknown parent ${parentId}`);
    }
    if (parent.parentId !== null) {
      throw new Error(
        "TodoService: sub-todos are single-level (parent is a child)",
      );
    }
    if (childId && this.items.some((x) => x.parentId === childId)) {
      throw new Error("TodoService: cannot nest an item that has children");
    }
  }

  // Absence policy for the mutators below (items / logs / meetings):
  // **updates throw, deletes are idempotent no-ops**. `update` / `updateMeeting`
  // (and the reply edits via `userNote`) reject an unknown id — patching
  // something that isn't there is a caller bug worth surfacing. `remove` /
  // `removeLog` / `removeMeeting` / `removeLogReply` instead return quietly when
  // the target is already gone, so a double-delete (e.g. a keyboard delete racing
  // a re-sync) is harmless and `persist()` is skipped when nothing changed.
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
    this.guardParent(item.id, item.parentId);
    this.items.push(item);
    this.logs.push(...curatedSystemEntries(null, item, at));
    this.persist();
    return clone(item);
  }

  async update(id: string, patch: Partial<TaskItem>): Promise<TaskItem> {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error(`TodoService.update: unknown item ${id}`);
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
    if ("parentId" in patch) this.guardParent(next.id, next.parentId);
    // Stamp/clear `archivedAt` on horizon transitions into/out of `archived`,
    // unless the caller set it explicitly (SPEC §3.3) — mirrors MemoryStore.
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
    this.items[idx] = next;
    this.logs.push(...curatedSystemEntries(prev, next, at));
    this.persist();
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
    this.persist();
  }

  // Reorder top-level items to match `orderedIds`, keeping each parent's children
  // adjacent (mirrors MemoryStore.reorder). Ids absent from `orderedIds` keep
  // their relative order at the end.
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
    for (const it of this.items) if (!out.includes(it)) out.push(it);
    this.items = out;
    this.persist();
  }

  // --- Activity log (PLAN-UNIFIED-LOG, SPEC §3.7 / §5.10) ------------------
  //
  // One unified `logs[]` holds both kinds. `user` notes are appended/edited/
  // removed here; `system` milestone lines are appended by the mutation methods
  // (`create` / `update` / `remove` / `updateMeeting`) and are immutable — they
  // are never edited or removed by `editLog` / `removeLog` (those guard
  // `kind === "activity"`).

  // The day-scoped, time-ordered view (default day = today). Both kinds already
  // live in one array, so `buildTimeline` only day-scopes + sorts (the shared
  // pure fn, so `local`/memory agree).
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
    this.persist();
    return clone(entry);
  }

  // Edit a user note. System entries are immutable — an id that resolves to a
  // non-`user` entry (or no entry) is rejected.
  async editLog(id: string, body: string): Promise<LogEntry> {
    const entry = this.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`TodoService.editLog: unknown user log ${id}`);
    entry.body = body;
    entry.editedAt = now();
    this.persist();
    return clone(entry);
  }

  // Physical delete for the first cut (SPEC §8): drop the entry from `logs[]`.
  // System entries are immutable — only `user` entries are removable.
  // `deletedAt` stays reserved on the type for a later logical-delete switch.
  async removeLog(id: string): Promise<void> {
    const before = this.logs.length;
    this.logs = this.logs.filter(
      (l) => !(l.id === id && l.kind === "activity"),
    );
    if (this.logs.length !== before) this.persist();
  }

  // Resolve a user note by id for reply mutations, defaulting its `replies` for
  // entries written before the field existed. Rejects a system / missing id —
  // replies hang only off user notes (SPEC §3.7).
  private userNote(id: string): ActivityLogEntry {
    const entry = this.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`TodoService: unknown user log ${id}`);
    if (!entry.replies) entry.replies = [];
    return entry;
  }

  // Append a one-level reply to a user note. The store mints the reply's id /
  // `createdAt`; returns the updated parent entry (mirrors `appendLog`).
  async appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    const parent = this.userNote(parentId);
    parent.replies.push({ id: newString(), body, createdAt: now() });
    this.persist();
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
      throw new Error(`TodoService.editLogReply: unknown reply ${replyId}`);
    reply.body = body;
    this.persist();
    return clone(parent);
  }

  async removeLogReply(parentId: string, replyId: string): Promise<void> {
    const parent = this.userNote(parentId);
    const before = parent.replies.length;
    parent.replies = parent.replies.filter((r) => r.id !== replyId);
    if (parent.replies.length !== before) this.persist();
  }

  // --- Meetings (right-pane Meetings list) ---------------------------------
  //
  // Day-scoped, like `logs`: `setMeetings` reconciles the day's list against a
  // fresh set of titles (from the registration popover); `updateMeeting` edits a
  // meeting's `notes` / `comments`. The EOD pipeline mirrors each to a
  // file and clears the list. A first completion appends one immutable
  // `meeting.done` system entry to the unified `logs[]` (append-once, §5.2).

  async listMeetings(): Promise<MeetingItem[]> {
    return clone(this.meetings);
  }

  async getMeeting(id: string): Promise<MeetingItem | null> {
    const m = this.meetings.find((x) => x.id === id);
    return m ? clone(m) : null;
  }

  // Append new meetings from the popover's titles (existing rows untouched —
  // title edits / deletion / done are per-row actions). New meetings start
  // not-done with empty notes. Returns the full list.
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
        tags: [],
        comments: [],
        createdAt: at,
        updatedAt: at,
      });
    }
    if (titles.length > 0) this.persist();
    return clone(this.meetings);
  }

  // Patch a meeting's editable fields (`title` / `done` / `notes` / `tags` /
  // `comments`).
  // `id` / `createdAt` are owned and never patched; `updatedAt` is stamped here.
  async updateMeeting(
    id: string,
    patch: Partial<MeetingItem>,
  ): Promise<MeetingItem> {
    const idx = this.meetings.findIndex((x) => x.id === id);
    if (idx < 0)
      throw new Error(`TodoService.updateMeeting: unknown meeting ${id}`);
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
    // Append-once `meeting.done` system entry (PLAN-UNIFIED-LOG §5.2): on the
    // first false→true completion (guarded by `completedAt == null`), stamp
    // `completedAt` AND append one immutable system line to `logs[]`.
    // `completedAt` is **never cleared** — unchecking and re-checking touch
    // neither it nor the log, so the milestone is recorded exactly once.
    if (next.done && !prev.done && next.completedAt == null) {
      next.completedAt = at;
      this.logs.push(meetingDoneEntry(next, at));
    }
    this.meetings[idx] = next;
    this.persist();
    return clone(next);
  }

  // Delete is JSON-only and never touches the file tree (matching `remove`
  // above). Meeting `.md` files are written **only** at end-of-day; deleting a
  // meeting during the day removes it before any file exists, so there is
  // nothing to unlink. A meeting that already survived an end-of-day has been
  // cleared from `meetings[]` and is no longer reachable here — its exported
  // `meeting/YYYYMM/*.md` is a finalized artifact and is intentionally left in
  // place (cleanup of finalized files is out of scope; see notes/IDEA.ja.md).
  async removeMeeting(id: string): Promise<void> {
    const before = this.meetings.length;
    this.meetings = this.meetings.filter((m) => m.id !== id);
    if (this.meetings.length !== before) this.persist();
  }

  // --- Working-day session (PLAN-WORKDAY) ----------------------------------
  //
  // The session is the persisted `sessionStartedAt`. It opens lazily on the first
  // day-scoped mutation (`ensureSession`) or explicitly via `startDay` (a nicer
  // morning state), and closes at end-of-day (`clearDay`). The working day is
  // derived from it, so EOD and the daily export target the session's day.

  // Explicitly open the session if not already started (the empty-state `Start
  // day` button). A no-op while a session is running. Returns the current value.
  async startDay(): Promise<string | null> {
    if (this.sessionStartedAt === null) {
      this.sessionStartedAt = now();
      this.persist();
    }
    return this.sessionStartedAt;
  }

  // The renderer's view of the session (empty-state greeting, §6): when it
  // started, whether the last EOD can still be undone, and the day the last EOD
  // finalized (to disable a same-day `Start day`).
  async getSessionState(): Promise<SessionState> {
    return {
      startedAt: this.sessionStartedAt,
      canUndoEndOfDay: this.undoSnapshot !== null,
      lastSessionDay: this.lastSessionDay,
    };
  }

  // Whether a daily-log file already exists for the current calendar day — so
  // `Start day` can warn before a new session would overwrite it at the next EOD
  // (§2). Uses `now()` (the picker's "today"), not the session day; `false` with
  // no vault.
  async dailyLogExists(): Promise<boolean> {
    if (!this.vault) return false;
    return (await statIfExists(this.vault.dailyPath(new Date()))) !== null;
  }

  // Single end-of-day pipeline (PLAN-FILE-STORAGE Phase 5.2), collapsing the old
  // split of `endOfDay` (export + clear) and `archiveDone` (archive) into one
  // atomic-ish sequence:
  //
  //   1. Mirror to per-item files every item changed today (updatedAt local-day
  //      is today, OR referenced by a today system log entry), plus every done
  //      item about to be archived (force-written so its file isn't stale).
  //   2. Write daily/YYYYMM/YYYYMMDD.md from the day's timeline.
  //   3. Archive done items: write the final archived file + an archived.md row,
  //      then drop them from `items` (archive is index-only — no horizon mutation
  //      entry; `archivedAt` is stamped on the written file/row, §3.3).
  //   4. Clear the day's `logs` AND `meetings`; persist.
  //
  // Ordering matters for crash-safety (cross-cutting "Partial-failure"): all
  // files + the index are written BEFORE `items` is trimmed and the day's streams
  // are cleared, so a crash mid-EOD leaves data recoverable from JSON (re-run EOD).
  // Returns `null` when there is no vault (memory/test fallback) — the day's
  // streams are still cleared.
  async endOfDay(): Promise<ExportSummary | null> {
    // Snapshot the day's streams before anything clears them, so `undoEndOfDay`
    // can restore them (session-only). Skip the snapshot for an empty day —
    // there is nothing to put back.
    this.captureUndoSnapshot();
    // The working day is the session's start day (PLAN-WORKDAY §2), not "now" —
    // so an EOD pressed past midnight still targets the day the work happened on.
    // Falls back to now for a session-less (Start-day-skipped, zero-activity) EOD.
    const startedAt = this.sessionStartedAt;
    const day = startedAt ? new Date(startedAt) : new Date();
    this.lastSessionDay = localDayKey(day);
    const workedMinutes = startedAt
      ? Math.round((Date.now() - new Date(startedAt).getTime()) / 60000)
      : null;
    if (!this.vault) {
      this.clearDay();
      return null;
    }
    const vault = this.vault;
    const todayKey = localDayKey(day);

    // Archive top-level done items, cascading to their children. A done CHILD is
    // never archived on its own — its accomplishment stays visible under the
    // parent (SPEC §3.3) — but when a top-level parent is done it is archived
    // together with all its children, retiring the record with its context once
    // the whole tree completes.
    const doneParentIds = new Set(
      this.items
        .filter(
          (it) =>
            it.parentId === null &&
            it.status === "done" &&
            it.horizon !== "archived",
        )
        .map((it) => it.id),
    );
    const doneToArchive = this.items.filter(
      (it) =>
        it.horizon !== "archived" &&
        (doneParentIds.has(it.id) ||
          (it.parentId !== null && doneParentIds.has(it.parentId))),
    );
    const doneIds = new Set(doneToArchive.map((it) => it.id));
    // Items referenced by a today system log entry (created/done/archived/…) —
    // their `link.id` flags "touched today" for the mirror step.
    const touchedToday = new Set(
      this.logs.flatMap((e) =>
        e.kind === "system" && e.link?.kind === "item" ? [e.link.id] : [],
      ),
    );

    // Step 1 — mirror items changed today that are NOT about to be archived
    // (the archived ones get their final file in step 3).
    let itemFileCount = 0;
    for (const it of this.items) {
      if (doneIds.has(it.id)) continue;
      // Session-based "changed" test (PLAN-WORKDAY §4.1): an item edited since the
      // session started, OR referenced by a system log entry this session. ISO
      // strings sort lexicographically = chronologically. This is stricter than
      // the old calendar-day test — a title/notes edit emits no curated entry, so
      // it is absent from `touchedToday`, but `updatedAt >= startedAt` still
      // catches it. Falls back to the calendar day for a session-less EOD.
      const changedThisSession =
        startedAt != null
          ? it.updatedAt >= startedAt || touchedToday.has(it.id)
          : localDayKey(new Date(it.updatedAt)) === todayKey ||
            touchedToday.has(it.id);
      if (changedThisSession) {
        await writeItemFile(vault, it);
        itemFileCount += 1;
      }
    }

    // Step 2 — daily activity log.
    const itemCount = await exportDailyLog(
      this.logs,
      this.items,
      this.meetings,
      this.notes,
      vault.dailyPath(day),
      (it) => vault.itemLinkTarget(it),
      (m) => vault.meetingLinkTarget(m),
      day,
    );

    // Step 3 — archive done items (file + index row, then drop from JSON).
    const at = now();
    for (const it of doneToArchive) {
      const archived: TaskItem = {
        ...it,
        horizon: "archived",
        archivedAt: it.archivedAt ?? at,
      };
      await writeItemFile(vault, archived);
      await appendArchived(vault, toArchivedRef(vault, archived));
      itemFileCount += 1;
    }
    this.items = this.items.filter((it) => !doneIds.has(it.id));

    // Step 3.5 — mirror the day's meetings to `meeting/YYYYMM/` files (their
    // notes survive the day; the list itself is cleared in step 4). Skip
    // meetings with no notes/comments — a bare title + done isn't worth a file.
    let meetingCount = 0;
    for (const meeting of this.meetings) {
      if (!meetingHasContent(meeting)) continue;
      await writeMeetingFile(vault, meeting);
      meetingCount += 1;
    }

    // Step 4 — clear the day's streams and persist.
    this.clearDay();

    return {
      dir: vault.root,
      itemCount,
      fileCount: 1,
      archivedCount: doneToArchive.length,
      itemFileCount,
      meetingCount,
      workedMinutes,
    };
  }

  // Clear the day's activity log (user + system entries), meetings, AND the
  // daily-notes document (all day-scoped — the blob only holds the current
  // day's, §3.7 / Phase 5). Kept separate so tests can exercise the mutation
  // without a vault, and so the no-filesystem EOD path reuses it.
  clearDay(): void {
    if (
      this.logs.length === 0 &&
      this.meetings.length === 0 &&
      this.notes === "" &&
      this.sessionStartedAt === null
    )
      return;
    this.logs = [];
    this.meetings = [];
    this.notes = "";
    // Tear the session down too (PLAN-WORKDAY §4.1): the next day-scoped mutation
    // (or `startDay`) opens a fresh session.
    this.sessionStartedAt = null;
    this.persist();
  }

  // --- Undo end-of-day (session-only, SPEC §5.10) --------------------------
  //
  // EOD clears the day's streams (`logs` / `meetings` / `notes`); undo puts them
  // back from a single in-memory snapshot taken just before the clear. It does
  // NOT touch the file tree — the daily Markdown file and any meeting files that
  // EOD wrote are left in place (a re-run of EOD overwrites them) — and it does
  // NOT un-archive items (by design). The snapshot lives only for this process,
  // holds only the most recent EOD, and is consumed on undo.

  // Capture the day's streams unless the day was empty (nothing to undo).
  private captureUndoSnapshot(): void {
    if (
      this.logs.length === 0 &&
      this.meetings.length === 0 &&
      this.notes === ""
    ) {
      this.undoSnapshot = null;
      return;
    }
    this.undoSnapshot = {
      logs: clone(this.logs),
      meetings: clone(this.meetings),
      notes: this.notes,
    };
  }

  // True while the last EOD can still be undone (the renderer uses this to show
  // the undo affordance after a relaunch / re-sync).
  canUndoEndOfDay(): boolean {
    return this.undoSnapshot !== null;
  }

  // Restore the snapshotted streams. To stay safe against anything appended
  // after EOD, the snapshot is MERGED back (snapshot entries first, then any
  // current entries not already present by id); notes are joined when both are
  // non-empty. Returns false when there is nothing to undo. The snapshot is
  // consumed on success.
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
    this.persist();
    return true;
  }

  // --- Archived items, sourced from the file tree (PLAN-FILE-STORAGE Phase 6) -

  // The `archived.md` index rows (newest-archived first, as stored).
  async archivedRefs(): Promise<ArchivedRef[]> {
    if (!this.vault) return [];
    return readArchivedIndex(this.vault);
  }

  // Read one full archived item from its per-item file (read-only DetailPage).
  async getArchived(id: string): Promise<TaskItem | null> {
    if (!this.vault) return null;
    const ref = (await readArchivedIndex(this.vault)).find((r) => r.id === id);
    if (!ref) return null;
    return readItemFileByPath(this.vault, ref.path);
  }

  // Restore an archived item to the active board: read it back, drop its index
  // row, refresh its file, and push it into `items`. The pre-archive horizon is
  // not preserved (archive is index-only now), so it lands on `someday` — a
  // neutral active horizon to re-triage (Phase 6.2) — with `archivedAt` cleared.
  async restore(id: string): Promise<TaskItem> {
    if (!this.vault) throw new Error("TodoService.restore: no vault");
    const ref = (await readArchivedIndex(this.vault)).find((r) => r.id === id);
    if (!ref)
      throw new Error(`TodoService.restore: unknown archived item ${id}`);
    const item = await readItemFileByPath(this.vault, ref.path);
    if (!item) throw new Error(`TodoService.restore: file missing for ${id}`);
    const at = now();
    // Restore pushes an `item.restored` entry into the day-scoped `logs[]`, so it
    // must belong to a started session (PLAN-WORKDAY §4.1).
    this.ensureSession(at);
    const restored: TaskItem = {
      ...item,
      horizon: "someday",
      archivedAt: null,
      updatedAt: at,
    };
    await removeArchived(this.vault, id);
    await writeItemFile(this.vault, restored); // keep the mirror current
    this.items.push(restored);
    // Surface the restore as a curated milestone (the file read above carries the
    // pre-restore `horizon: "archived"`, so this emits `item.restored`).
    this.logs.push(...curatedSystemEntries(item, restored, at));
    this.persist();
    return clone(restored);
  }

  // --- Daily notes (day-scoped free-form document, PLAN-DAILY-NOTES) --------
  //
  // One day-scoped Markdown string, edited as a whole (unlike the append-only
  // log). Renderer-driven autosave (no `store-changed`); exported as lede prose
  // into the daily file and cleared at end-of-day (via `clearDay`).

  async getDailyNotes(): Promise<string> {
    return this.notes;
  }

  async saveDailyNotes(body: string): Promise<string> {
    this.ensureSession(now());
    this.notes = body;
    this.persist();
    return this.notes;
  }

  // --- Standalone Wiki pages, backed by the file tree (SPEC §6.7) -----------
  //
  // Wiki pages live ONLY as `wiki/<slug>.md` files (the filename is the identity)
  // — never in `data.json` — so they need no schema change and are not day-scoped
  // or archived. The file's body/tags/comments are encoded by wikiMarkdown.ts
  // (see wikiFiles.ts). `getWiki` returns null with no vault (memory/test
  // fallback) or for a not-yet-created page; `saveWiki` writes the whole page (the
  // renderer holds the authoritative `WikiPage` and sends the next one — there is
  // no in-memory page state here to read-modify-write), created on first save.

  // Attach a wiki page's filesystem-derived timestamps. A wiki file carries no
  // Todaily frontmatter, so its timestamps come from the file's stat: mtime is
  // the last edit, birthtime the creation. birthtime is unreliable on some
  // filesystems (reported as 0 / epoch, or after mtime), so fall back to mtime
  // and never report a creation later than the last edit. Returns the page
  // unchanged if the stat fails (e.g. the file was removed mid-flight).
  private async withWikiTimestamps(
    name: string,
    page: WikiPage,
  ): Promise<WikiPage> {
    if (!this.vault) return page;
    try {
      const s = await stat(this.vault.wikiPath(name));
      const updatedAt = s.mtime.toISOString();
      const birth = s.birthtime.getTime();
      const createdAt =
        birth > 0 && birth <= s.mtime.getTime()
          ? s.birthtime.toISOString()
          : updatedAt;
      return { ...page, createdAt, updatedAt };
    } catch {
      return page;
    }
  }

  async getWiki(name: string): Promise<WikiPage | null> {
    if (!this.vault) return null;
    const page = await readWikiByName(this.vault, name);
    if (!page) return null;
    return this.withWikiTimestamps(name, page);
  }

  async saveWiki(page: WikiPage): Promise<WikiPage> {
    if (!this.vault) throw new Error("TodoService.saveWiki: no vault");
    // Detect a first creation (no file yet) so a `wiki.created` milestone is
    // logged exactly once — later edits overwrite the file silently. The check
    // is a cheap `access`; the write follows regardless.
    const existed =
      (await statIfExists(this.vault.wikiPath(page.name))) !== null;
    await writeWikiFile(this.vault, page);
    if (!existed) {
      const at = now();
      this.ensureSession(at);
      this.logs.push(wikiCreatedEntry(page.name, at));
      this.persist();
    }
    // Echo the saved page back with fresh stat timestamps so the renderer's
    // "Updated" reflects this write without a reopen (the write just bumped mtime).
    return this.withWikiTimestamps(page.name, clone(page));
  }

  // List every wiki page (the Wiki index, SPEC §6.7): a cheap recursive scan of
  // `wiki/**/*.md` (names + mtime only, no body read). Empty without a vault.
  async listWiki(): Promise<WikiRef[]> {
    if (!this.vault) return [];
    return listWikiFiles(this.vault);
  }

  // Cross-cutting tag search (SPEC §6.8). Tasks / meetings / log notes come from
  // the in-memory working set (active items, the day's meetings + logs); wiki
  // hits need a `wiki/**/*.md` scan. Matching is case-insensitive: structured
  // `tags[]` for items / meetings, inline `#tag` body tokens for log notes
  // (reusing `bodyHasTag`). Archived items and past EOD exports are out of scope.
  async searchTag(tag: string): Promise<TagSearchResult> {
    const want = tag.toLowerCase();
    const hasTag = (tags: string[]) =>
      tags.some((t) => t.toLowerCase() === want);
    const items = this.items.filter((it) => hasTag(it.tags)).map(clone);
    const meetings = this.meetings.filter((m) => hasTag(m.tags)).map(clone);
    const notes = this.logs
      .filter(
        (l): l is ActivityLogEntry =>
          l.kind === "activity" && bodyHasTag(l.body, tag),
      )
      .map(clone);
    const wiki = this.vault ? await searchWikiFilesByTag(this.vault, tag) : [];
    return { items, meetings, notes, wiki };
  }

  // Every distinct tag with its count (SPEC §6.8), backing the Tags index. Same
  // sources as `searchTag`; each entity counts once per tag, merged
  // case-insensitively (display keeps the first-seen casing). Sorted by name.
  async listTags(): Promise<TagCount[]> {
    const counts = new Map<string, TagCount>();
    const add = (tags: string[]) => {
      const seen = new Set<string>();
      for (const t of tags) {
        const key = t.toLowerCase();
        if (seen.has(key)) continue; // count each entity once per tag
        seen.add(key);
        const cur = counts.get(key);
        if (cur) cur.count++;
        else counts.set(key, { tag: t, count: 1 });
      }
    };
    for (const it of this.items) add(it.tags);
    for (const m of this.meetings) add(m.tags);
    for (const l of this.logs) if (l.kind === "activity") add(bodyTags(l.body));
    if (this.vault)
      for (const tags of await collectWikiTags(this.vault)) add(tags);
    return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
  }

  // Rename a page: move its file to the slug of `page.name` and write `page`
  // there. Rejects with `wiki-rename-conflict` if a different page already
  // occupies the target (no clobber). Wikilink references elsewhere are left
  // unchanged (dangling, Obsidian-style) — there is no vault-wide rewrite.
  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    if (!this.vault) throw new Error("TodoService.renameWiki: no vault");
    await renameWikiFile(this.vault, from, page);
    return clone(page);
  }

  // Delete a page's file (no-op without a vault or for a never-saved page). Logs
  // a `wiki.deleted` milestone only when a file actually existed — a never-saved
  // page deletes silently (matching removeWikiFile's no-op).
  async removeWiki(name: string): Promise<void> {
    if (!this.vault) return;
    const existed = (await statIfExists(this.vault.wikiPath(name))) !== null;
    await removeWikiFile(this.vault, name);
    if (existed) {
      const at = now();
      this.ensureSession(at);
      this.logs.push(wikiDeletedEntry(name, at));
      this.persist();
    }
  }

  // Flush any pending debounced write (call on app quit).
  flush(): Promise<void> {
    return this.file.flush();
  }
}
