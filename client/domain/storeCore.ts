// The vault-independent core of the store: every in-memory mutation over the
// day's working set (items, the unified activity log, dailyTasks, daily notes, the
// working-day session, and the undo snapshot). It depends only on the shared
// `StoreState` + the injected `persist` — no filesystem, no React/DOM — so it is
// pure TS that BOTH the renderer (`client/store/memoryStore.ts`) and the Electron
// backend (`backend/store/itemService.ts` extends it) share, giving
// "same behavior in every mode" by construction rather than by two hand-kept
// copies.
//
// The vault file tree, end-of-day pipeline, and Wiki page IO live outside this
// core (Electron's FileTreeService / PipelineService; the in-memory store keeps
// Wiki pages in a Map): they wrap the core's milestone emitters
// (`logWikiCreated` / `pushSystemLog` / `logWikiDeleted`) and stream clearers
// (`captureUndoSnapshot` / `clearDay`).
//
// Absence policy for the mutators here (items / logs / dailyTasks):
// **updates throw, deletes are idempotent no-ops**. `update` / `updateDailyTask`
// (and the reply edits via `userNote`) reject an unknown id — patching something
// that isn't there is a caller bug worth surfacing. `remove` / `removeLog` /
// `removeDailyTask` / `removeLogReply` instead return quietly when the target is
// already gone, so a double-delete (e.g. a keyboard delete racing a re-sync) is
// harmless and `persist()` is skipped when nothing changed.

import { newString } from "../lib/hqid7";
import {
  commandRanEntry,
  curatedSystemEntries,
  dailyTaskCreatedEntry,
  dailyTaskDeletedEntry,
  dailyTaskDoneEntry,
  dailyTaskPromotedEntry,
  dailyTaskStarEntry,
  dailyTaskTagsEntry,
  tagsChanged,
  toItemSystemEntry,
  wikiCreatedEntry,
  wikiDeletedEntry,
} from "./events";
import { bodyHasTag, bodyTags } from "./parseMessage";
import { buildTimeline } from "./timeline";
import type {
  ActivityLogEntry,
  DailyTask,
  EntryLog,
  LogEntry,
  NewTodoItem,
  SessionState,
  SystemLogEntry,
  TagCount,
  TagSearchResult,
  TodoItem,
  WikiRef,
} from "./types";
import { clone, now } from "./util";

export interface StoreState {
  items: TodoItem[];
  // The unified, day-scoped activity log (schema 5): one
  // append-ordered array holding both `user` notes and `system` milestone lines.
  // Mirrored to the daily file and cleared at end-of-day.
  logs: LogEntry[];
  // The day-scoped Daily tasks list (schema 4). Inlined into the daily file and
  // cleared at end-of-day, like `logs` (SPEC#daily-tasks).
  dailyTasks: DailyTask[];
  // The day's free-form Markdown document. Exported as lede
  // prose into the daily file and cleared at end-of-day, like `logs`.
  notes: string;
  // When the current working-day session started: the working day
  // is derived from this (not `new Date()`), so end-of-day targets the session's
  // day even across midnight. Persisted (defended with `?? null`); set by the
  // first day-scoped mutation (`ensureSession`) or explicit `startDay`, cleared at
  // end-of-day.
  sessionStartedAt: string | null;
  // The local `YYYY-MM-DD` finalized by the most recent end-of-day (in-memory
  // only — lost on relaunch, by design): used to disable a same-day `Start day`
  // until the working day has rolled over. NOT persisted.
  lastSessionDay: string | null;
  // Undo-end-of-day snapshot (session-only, in-memory): the day-scoped streams
  // (`logs` / `dailyTasks` / `notes`) captured just before the most recent
  // `endOfDay` cleared them, so `undoEndOfDay` can put them back. NOT persisted
  // — it lives only for this process, holds only the last EOD, and is dropped
  // once consumed. Archived items are intentionally NOT snapshotted (undo never
  // un-archives — by design).
  undoSnapshot: {
    logs: LogEntry[];
    dailyTasks: DailyTask[];
    notes: string;
  } | null;
}

// A write-through of the day's persisted streams. The Electron store injects a
// debounced atomic file write; the in-memory store injects a no-op.
export type Persist = () => void;

export class StoreCore {
  constructor(
    protected readonly state: StoreState,
    protected readonly persist: Persist,
  ) {}

  // Lazily start the working-day session on the first day-scoped mutation
  // so a user never has to press `Start day`. Piggybacks on
  // the caller's own `persist()` (it doesn't write on its own). Public so the
  // pipeline's `restore` can open a session before logging into the day.
  ensureSession(at: string): void {
    if (this.state.sessionStartedAt === null) this.state.sessionStartedAt = at;
  }

  // Reject a parent reference that would break the single-level rule (SPEC#sub-todos):
  // the target must exist, must not itself be a child, and `childId` (if it has
  // children of its own) must not become a child. `null` clears the parent.
  private guardParent(childId: string | null, parentId: string | null): void {
    if (parentId === null) return;
    if (parentId === childId) {
      throw new Error("TodoService: an item cannot be its own parent");
    }
    const parent = this.state.items.find((x) => x.id === parentId);
    if (!parent) {
      throw new Error(`TodoService: unknown parent ${parentId}`);
    }
    if (parent.parentId !== null) {
      throw new Error(
        "TodoService: sub-todos are single-level (parent is a child)",
      );
    }
    if (childId && this.state.items.some((x) => x.parentId === childId)) {
      throw new Error("TodoService: cannot nest an item that has children");
    }
  }

  async list(): Promise<TodoItem[]> {
    return clone(this.state.items);
  }

  async get(id: string): Promise<TodoItem | null> {
    const it = this.state.items.find((x) => x.id === id);
    return it ? clone(it) : null;
  }

  // Dual-write a milestone: the full `SystemLogEntry`s land in the day-scoped
  // Timeline `logs[]`, and their lighter `ItemSystemEntry` twins land in the
  // subject's own durable `logs[]` (SPEC#timeline). The single place the
  // dual-write invariant is enforced — `create` / `update` / `updateDailyTask`
  // all route through here.
  private dualWrite(
    entries: SystemLogEntry[],
    subject: { logs: EntryLog[] },
  ): void {
    this.state.logs.push(...entries);
    subject.logs.push(...entries.map(toItemSystemEntry));
  }

  async create(input: NewTodoItem): Promise<TodoItem> {
    const at = now();
    this.ensureSession(at);
    const item: TodoItem = {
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
    this.guardParent(item.id, item.parentId);
    this.state.items.push(item);
    this.dualWrite(curatedSystemEntries(null, item, at), item);
    this.persist();
    return clone(item);
  }

  async update(id: string, patch: Partial<TodoItem>): Promise<TodoItem> {
    const idx = this.state.items.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error(`TodoService.update: unknown item ${id}`);
    const prev = this.state.items[idx];
    const at = now();
    this.ensureSession(at);
    // id/createdAt are store-owned and never patched; updatedAt is stamped here.
    const next: TodoItem = {
      ...prev,
      ...clone(patch),
      id: prev.id,
      createdAt: prev.createdAt,
      updatedAt: at,
    };
    if ("parentId" in patch) this.guardParent(next.id, next.parentId);
    // Stamp/clear `archivedAt` on horizon transitions into/out of `archived`,
    // unless the caller set it explicitly (SPEC#status-and-horizon).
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
    this.state.items[idx] = next;
    // `next.logs` already carries `prev`'s entries (or the patch's, when the
    // renderer sent a comment edit), so `dualWrite` appends in place.
    this.dualWrite(curatedSystemEntries(prev, next, at), next);
    this.persist();
    return clone(next);
  }

  // Cascades to sub-todos (single-level), logging a `deleted` entry for each.
  async remove(id: string): Promise<void> {
    const at = now();
    const removed = this.state.items.filter(
      (x) => x.id === id || x.parentId === id,
    );
    if (removed.length === 0) return;
    this.ensureSession(at);
    this.state.items = this.state.items.filter(
      (x) => x.id !== id && x.parentId !== id,
    );
    for (const it of removed)
      this.state.logs.push(...curatedSystemEntries(it, null, at));
    this.persist();
  }

  // Reorder items to match `orderedIds`, keeping each parent's children adjacent.
  // Both top-level rows and a parent's subitems are ranked, so passing child ids
  // reorders siblings too (the detail page's subitem drag); a caller that lists
  // only top-level ids leaves children in their existing order (a stable sort
  // with every child ranked MAX). Ids absent from `orderedIds` keep their
  // relative order at the end.
  async reorder(orderedIds: string[]): Promise<void> {
    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    const byRank = (a: TodoItem, b: TodoItem) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER);
    const children = new Map<string, TodoItem[]>();
    for (const it of this.state.items) {
      if (!it.parentId) continue;
      const arr = children.get(it.parentId) ?? [];
      arr.push(it);
      children.set(it.parentId, arr);
    }
    for (const arr of children.values()) arr.sort(byRank);
    const top = this.state.items.filter((it) => !it.parentId).sort(byRank);
    const out: TodoItem[] = [];
    for (const parent of top) {
      out.push(parent);
      for (const c of children.get(parent.id) ?? []) out.push(c);
    }
    for (const it of this.state.items) if (!out.includes(it)) out.push(it);
    this.state.items = out;
    this.persist();
  }

  // --- Activity log (SPEC#timeline / SPEC#timeline) -----------------------------------
  //
  // One unified `logs[]` holds both kinds. `user` notes are appended/edited/
  // removed here; `system` milestone lines are appended by the mutation methods
  // (`create` / `update` / `remove` / `updateDailyTask`) and are immutable — they
  // are never edited or removed by `editLog` / `removeLog` (those guard
  // `kind === "activity"`).

  // The day-scoped, time-ordered view (default day = today). Both kinds already
  // live in one array, so `buildTimeline` only day-scopes + sorts (the shared
  // pure fn, so `local`/memory agree).
  async timeline(): Promise<LogEntry[]> {
    return buildTimeline(this.state.logs);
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
    this.state.logs.push(entry);
    this.persist();
    return clone(entry);
  }

  // Append a standalone `command.run` system line (SPEC#commands).
  async logCommandRun(message: string): Promise<void> {
    const at = now();
    this.ensureSession(at);
    this.state.logs.push(commandRanEntry(message, at));
    this.persist();
  }

  // Edit a user note. System entries are immutable — an id that resolves to a
  // non-`user` entry (or no entry) is rejected.
  async editLog(id: string, body: string): Promise<LogEntry> {
    const entry = this.state.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`TodoService.editLog: unknown user log ${id}`);
    entry.body = body;
    entry.editedAt = now();
    this.persist();
    return clone(entry);
  }

  // Set the "favorite" mark on a user note (SPEC#timeline). Display-only; fires no
  // milestone. System entries are immutable — a non-`activity` / missing id is rejected.
  async setLogImportant(id: string, important: boolean): Promise<LogEntry> {
    const entry = this.state.logs.find((l) => l.id === id);
    if (entry?.kind !== "activity")
      throw new Error(`TodoService.setLogImportant: unknown user log ${id}`);
    entry.important = important;
    this.persist();
    return clone(entry);
  }

  // Physical delete for the first cut (SPEC#non-goals): drop the entry from `logs[]`.
  // Both activity notes and system milestones are removable from the day-scoped
  // timeline (SPEC#timeline); system entries stay immutable as to *editing*
  // (`editLog` still rejects them). This only touches the timeline `logs[]` — an
  // entity's own copy of the milestone is removed separately via its Comments
  // pane. `deletedAt` stays reserved on the type for a later logical-delete switch.
  async removeLog(id: string): Promise<void> {
    const before = this.state.logs.length;
    this.state.logs = this.state.logs.filter((l) => l.id !== id);
    if (this.state.logs.length !== before) this.persist();
  }

  // Resolve a user note by id for reply mutations, defaulting its `replies` for
  // entries written before the field existed. Rejects a system / missing id —
  // replies hang only off user notes (SPEC#timeline).
  private userNote(id: string): ActivityLogEntry {
    const entry = this.state.logs.find((l) => l.id === id);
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

  // Set the "favorite" mark on a reply (SPEC#timeline), mirroring setLogImportant.
  async setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry> {
    const parent = this.userNote(parentId);
    const reply = parent.replies.find((r) => r.id === replyId);
    if (!reply)
      throw new Error(
        `TodoService.setLogReplyImportant: unknown reply ${replyId}`,
      );
    reply.important = important;
    this.persist();
    return clone(parent);
  }

  async removeLogReply(parentId: string, replyId: string): Promise<void> {
    const parent = this.userNote(parentId);
    const before = parent.replies.length;
    parent.replies = parent.replies.filter((r) => r.id !== replyId);
    if (parent.replies.length !== before) this.persist();
  }

  // --- DailyTasks (right-pane Daily tasks list) ---------------------------------
  //
  // Day-scoped, like `logs`: `addDailyTasks` appends the day's list from a fresh
  // set of titles (from the registration popover); `updateDailyTask` edits a
  // daily task's `notes` / `comments`. The EOD pipeline mirrors each to a file and
  // clears the list. A first completion appends one immutable `dailyTask.done`
  // system entry to the unified `logs[]` (append-once, SPEC#layout).

  async listDailyTasks(): Promise<DailyTask[]> {
    return clone(this.state.dailyTasks);
  }

  async getDailyTask(id: string): Promise<DailyTask | null> {
    const m = this.state.dailyTasks.find((x) => x.id === id);
    return m ? clone(m) : null;
  }

  // Append new daily tasks from the popover's titles (existing rows untouched —
  // title edits / deletion / done are per-row actions). New dailyTasks start
  // not-done with empty notes. Returns the full list.
  async addDailyTasks(titles: string[]): Promise<DailyTask[]> {
    const at = now();
    if (titles.length > 0) this.ensureSession(at);
    for (const title of titles) {
      const task: DailyTask = {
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
      };
      this.state.dailyTasks.push(task);
      // A creation is a milestone (mirrors `item.created` in `create`): dual-write
      // it to the Timeline and the new task's own log.
      this.dualWrite([dailyTaskCreatedEntry(task, at)], task);
    }
    if (titles.length > 0) this.persist();
    return clone(this.state.dailyTasks);
  }

  // Patch a daily task's editable fields (`title` / `done` / `notes` / `tags` /
  // `comments`).
  // `id` / `createdAt` are owned and never patched; `updatedAt` is stamped here.
  async updateDailyTask(
    id: string,
    patch: Partial<DailyTask>,
  ): Promise<DailyTask> {
    const idx = this.state.dailyTasks.findIndex((x) => x.id === id);
    if (idx < 0)
      throw new Error(`TodoService.updateDailyTask: unknown dailyTask ${id}`);
    const prev = this.state.dailyTasks[idx];
    const at = now();
    this.ensureSession(at);
    const next: DailyTask = {
      ...prev,
      ...clone(patch),
      id: prev.id,
      createdAt: prev.createdAt,
      updatedAt: at,
    };
    // Append-once `dailyTask.done` system entry: on the
    // first false→true completion (guarded by `completedAt == null`), stamp
    // `completedAt` AND append one immutable system line to `logs[]`.
    // `completedAt` is **never cleared** — unchecking and re-checking touch
    // neither it nor the log, so the milestone is recorded exactly once.
    if (next.done && !prev.done && next.completedAt == null) {
      next.completedAt = at;
      this.dualWrite([dailyTaskDoneEntry(next, at)], next);
    }
    // A tag-set change is a milestone too (mirrors `item.tags` in
    // `curatedSystemEntries`): dual-write it to the Timeline and the daily task's log.
    if (tagsChanged(prev.tags, next.tags)) {
      this.dualWrite([dailyTaskTagsEntry(next, next.tags, at)], next);
    }
    // A starred toggle is a milestone too (mirrors `item.starred` in
    // `curatedSystemEntries`): fires on every change, dual-written to the
    // Timeline and the daily task's log.
    if (prev.starred !== next.starred) {
      this.dualWrite([dailyTaskStarEntry(next, at)], next);
    }
    this.state.dailyTasks[idx] = next;
    this.persist();
    return clone(next);
  }

  // Delete is JSON-only and never touches the file tree (matching `remove`
  // above). Daily tasks have no per-task files; they are inlined into the daily
  // log only at end-of-day, so deleting one during the day simply drops it from
  // `dailyTasks[]` before any export exists. A daily task that already survived
  // an end-of-day has been cleared from the list and is no longer reachable here.
  async removeDailyTask(id: string): Promise<void> {
    const task = this.state.dailyTasks.find((m) => m.id === id);
    if (!task) return;
    const at = now();
    this.ensureSession(at);
    this.state.dailyTasks = this.state.dailyTasks.filter((m) => m.id !== id);
    // A deletion is a milestone (mirrors `item.deleted` in `remove`): push it
    // Timeline-only — the task is gone, so there is no surviving log to write onto.
    this.state.logs.push(dailyTaskDeletedEntry(task, at));
    this.persist();
  }

  // Promote a Daily task into a Todo item (SPEC#daily-tasks): mint a new item
  // carrying the task's `title` / `notes` / `tags` / `starred`, landing it as
  // fresh active work (`inbox` / `today`), then drop the source daily task — all
  // in one persist. The task's **human** comments carry over to the new item's
  // `logs[]` (its day-scoped system milestones do not — those belong to the day's
  // Timeline). One `item.created`-typed milestone is dual-written, phrased as a
  // promotion. Demotion (Todo → Daily task) is intentionally not supported.
  async promoteDailyTask(id: string): Promise<TodoItem> {
    const source = this.state.dailyTasks.find((m) => m.id === id);
    if (!source)
      throw new Error(`TodoService.promoteDailyTask: unknown dailyTask ${id}`);
    const at = now();
    this.ensureSession(at);
    const item: TodoItem = {
      id: newString(),
      title: source.title,
      description: "",
      notes: source.notes,
      // Carry the human comments; drop the day-scoped system milestones.
      logs: clone(source.logs).filter((e) => e.kind !== "system"),
      status: "inbox",
      horizon: "today",
      archivedAt: null,
      waitingSince: null,
      completedAt: null,
      droppedAt: null,
      starred: source.starred,
      urgent: false,
      important: false,
      size: null,
      due: null,
      tags: clone(source.tags),
      parentId: null,
      createdAt: at,
      updatedAt: at,
    };
    this.state.items.push(item);
    this.dualWrite([dailyTaskPromotedEntry(item, at)], item);
    this.state.dailyTasks = this.state.dailyTasks.filter((m) => m.id !== id);
    this.persist();
    return clone(item);
  }

  // Reorder dailyTasks to match `orderedIds`; ids absent from `orderedIds` keep
  // their relative order at the end (Array.sort is stable). DailyTasks are flat,
  // so there is no child-adjacency to preserve (cf. `reorder` above). A pure
  // reorder is JSON-only and not a milestone (SPEC#timeline).
  async reorderDailyTasks(orderedIds: string[]): Promise<void> {
    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    this.state.dailyTasks = [...this.state.dailyTasks].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
    this.persist();
  }

  // --- Working-day session -------------------------------------------------
  //
  // The session is the persisted `sessionStartedAt`. It opens lazily on the first
  // day-scoped mutation (`ensureSession`) or explicitly via `startDay` (a nicer
  // morning state), and closes at end-of-day (`clearDay`). The working day is
  // derived from it, so EOD and the daily export target the session's day.

  // Explicitly open the session if not already started (the empty-state `Start
  // day` button). A no-op while a session is running. Returns the current value.
  async startDay(): Promise<string | null> {
    if (this.state.sessionStartedAt === null) {
      this.state.sessionStartedAt = now();
      // Opening a fresh day retires the post-EOD undo affordance: undoing the
      // prior EOD into a just-started day makes no sense, and a lingering
      // snapshot would keep `canUndoEndOfDay` true so the greeting card never
      // closes (SPEC#timeline).
      this.state.undoSnapshot = null;
      this.persist();
    }
    return this.state.sessionStartedAt;
  }

  // The renderer's view of the session (empty-state greeting, SPEC#persistence): when it
  // started, whether the last EOD can still be undone, and the day the last EOD
  // finalized (to disable a same-day `Start day`).
  async getSessionState(): Promise<SessionState> {
    return {
      startedAt: this.state.sessionStartedAt,
      canUndoEndOfDay: this.state.undoSnapshot !== null,
      lastSessionDay: this.state.lastSessionDay,
    };
  }

  // Clear the day's activity log (user + system entries), dailyTasks, AND the
  // daily-notes document (all day-scoped — the blob only holds the current
  // day's, SPEC#timeline / Phase 5). Kept separate so tests can exercise the mutation
  // without a vault, and so the no-filesystem EOD path reuses it.
  clearDay(): void {
    if (
      this.state.logs.length === 0 &&
      this.state.dailyTasks.length === 0 &&
      this.state.notes === "" &&
      this.state.sessionStartedAt === null
    )
      return;
    this.state.logs = [];
    this.state.dailyTasks = [];
    this.state.notes = "";
    // Tear the session down too: the next day-scoped mutation
    // (or `startDay`) opens a fresh session.
    this.state.sessionStartedAt = null;
    this.persist();
  }

  // --- Undo end-of-day (session-only, SPEC#timeline) --------------------------
  //
  // EOD clears the day's streams (`logs` / `dailyTasks` / `notes`); undo puts them
  // back from a single in-memory snapshot taken just before the clear. It does
  // NOT touch the file tree — the daily Markdown file and any dailyTask files that
  // EOD wrote are left in place (a re-run of EOD overwrites them) — and it does
  // NOT un-archive items (by design). The snapshot lives only for this process,
  // holds only the most recent EOD, and is consumed on undo.

  // Capture the day's streams unless the day was empty (nothing to undo). Public
  // so the pipeline can snapshot just before it clears the day.
  captureUndoSnapshot(): void {
    if (
      this.state.logs.length === 0 &&
      this.state.dailyTasks.length === 0 &&
      this.state.notes === ""
    ) {
      this.state.undoSnapshot = null;
      return;
    }
    this.state.undoSnapshot = {
      logs: clone(this.state.logs),
      dailyTasks: clone(this.state.dailyTasks),
      notes: this.state.notes,
    };
  }

  // True while the last EOD can still be undone (the renderer uses this to show
  // the undo affordance after a relaunch / re-sync).
  canUndoEndOfDay(): boolean {
    return this.state.undoSnapshot !== null;
  }

  // Restore the snapshotted streams. To stay safe against anything appended
  // after EOD, the snapshot is MERGED back (snapshot entries first, then any
  // current entries not already present by id); notes are joined when both are
  // non-empty. Returns false when there is nothing to undo. The snapshot is
  // consumed on success.
  async undoEndOfDay(): Promise<boolean> {
    const snap = this.state.undoSnapshot;
    if (!snap) return false;
    const seenLogs = new Set(snap.logs.map((l) => l.id));
    this.state.logs = [
      ...clone(snap.logs),
      ...this.state.logs.filter((l) => !seenLogs.has(l.id)),
    ];
    const seenDailyTasks = new Set(snap.dailyTasks.map((m) => m.id));
    this.state.dailyTasks = [
      ...clone(snap.dailyTasks),
      ...this.state.dailyTasks.filter((m) => !seenDailyTasks.has(m.id)),
    ];
    this.state.notes =
      this.state.notes && snap.notes
        ? `${snap.notes}\n\n${this.state.notes}`
        : this.state.notes || snap.notes;
    this.state.undoSnapshot = null;
    this.persist();
    return true;
  }

  // --- Daily notes (day-scoped free-form document) -------------------------
  //
  // One day-scoped Markdown string, edited as a whole (unlike the append-only
  // log). Renderer-driven autosave (no `store-changed`); exported as lede prose
  // into the daily file and cleared at end-of-day (via `clearDay`).

  async getDailyNotes(): Promise<string> {
    return this.state.notes;
  }

  async saveDailyNotes(body: string): Promise<string> {
    this.ensureSession(now());
    this.state.notes = body;
    this.persist();
    return this.state.notes;
  }

  // --- Tags, in-memory sources (SPEC#tags) ---------------------------------
  //
  // The active items, the day's daily tasks, and the day's log notes. Wiki hits are
  // a file scan / in-memory Map owned by the caller; it passes them in so the
  // matching / counting logic stays here and stays unit-testable.

  // Cross-cutting tag search over the in-memory sources, combined with the
  // caller-supplied wiki hits. Matching is case-insensitive: structured `tags[]`
  // for items / dailyTasks, inline `#tag` body tokens for log notes (reusing
  // `bodyHasTag`). Archived items and past EOD exports are out of scope.
  searchTag(tag: string, wiki: WikiRef[]): TagSearchResult {
    const want = tag.toLowerCase();
    const hasTag = (tags: string[]) =>
      tags.some((t) => t.toLowerCase() === want);
    const items = this.state.items.filter((it) => hasTag(it.tags)).map(clone);
    const dailyTasks = this.state.dailyTasks
      .filter((m) => hasTag(m.tags))
      .map(clone);
    const notes = this.state.logs
      .filter(
        (l): l is ActivityLogEntry =>
          l.kind === "activity" && bodyHasTag(l.body, tag),
      )
      .map(clone);
    return { items, dailyTasks, notes, wiki };
  }

  // Every distinct tag with its count, merging the in-memory sources with the
  // caller-supplied wiki tag lists. Each entity counts once per tag, merged
  // case-insensitively (display keeps the first-seen casing). Sorted by name.
  listTags(extraTagLists: string[][]): TagCount[] {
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
    for (const it of this.state.items) add(it.tags);
    for (const m of this.state.dailyTasks) add(m.tags);
    for (const l of this.state.logs)
      if (l.kind === "activity") add(bodyTags(l.body));
    for (const tags of extraTagLists) add(tags);
    return [...counts.values()].sort((a, b) => a.tag.localeCompare(b.tag));
  }

  // --- Wiki milestones (in-memory log side of the Wiki page IO) ------------
  //
  // The page file itself is written/removed by the caller (FileTreeService in
  // Electron, an in-memory Map in MemoryStore); these record the one-time
  // `wiki.created` / `wiki.deleted` milestones in the day's log when the caller
  // determines a real create / delete happened.

  logWikiCreated(name: string): void {
    const at = now();
    this.ensureSession(at);
    this.state.logs.push(wikiCreatedEntry(name, at));
    this.persist();
  }

  // Push a pre-built system entry to the day-scoped Timeline (the caller mints it
  // when it needs the same entry in two places — e.g. a wiki tag change, whose
  // lighter twin is also embedded in the page file). Opens the session like the
  // other milestone emitters.
  pushSystemLog(entry: SystemLogEntry): void {
    this.ensureSession(entry.createdAt);
    this.state.logs.push(entry);
    this.persist();
  }

  logWikiDeleted(name: string): void {
    const at = now();
    this.ensureSession(at);
    this.state.logs.push(wikiDeletedEntry(name, at));
    this.persist();
  }
}
