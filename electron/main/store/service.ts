// The authoritative, persisted TodoStore for `ipc` mode (PLAN-ELECTRON Phase 4,
// SPEC §6). It runs in the Electron main process and is the single source of
// truth (SPEC §4.4): the renderer's IpcStore (Phase 5) round-trips here.
//
// Behavior intentionally mirrors client/store/memoryStore.ts — both run the same
// shared `diffItem` (client/domain/events.ts), so "same behavior in every mode"
// holds. The extras here are: persistence (write-through to FileStore), the
// single-level parent guard enforced as the final authority (SPEC §3.4), and
// `archiveDone()` for the manual end-of-day archive (SPEC §5.1 / §8).

import type { ItemEvent } from "../../../client/domain/events";
import { diffItem, seedEventId } from "../../../client/domain/events";
import { buildTimeline } from "../../../client/domain/timeline";
import type {
  Item,
  LogEntry,
  NewItem,
  TimelineEntry,
} from "../../../client/domain/types";
import { newString } from "../../../client/lib/hqid7";
import type { ExportSummary, TodoStore } from "../../../client/store/types";
import { exportDailyLog } from "../export/dailyLog";
import {
  CURRENT_SCHEMA,
  type FileStore,
  type PersistedBlob,
} from "./fileStore";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function now(): string {
  return new Date().toISOString();
}

export class TodoService implements TodoStore {
  private items: Item[];
  private log: ItemEvent[];
  private logs: LogEntry[];

  private constructor(
    private readonly file: FileStore,
    blob: PersistedBlob,
  ) {
    this.items = blob.items;
    this.log = blob.events;
    this.logs = blob.logs;
  }

  // Load the persisted blob and seed the event-id counter so freshly minted
  // event ids stay unique across the reload (SPEC §3.5).
  static async open(file: FileStore): Promise<TodoService> {
    const blob = await file.load();
    const maxEventId = blob.events.reduce((m, e) => Math.max(m, e.id), 0);
    seedEventId(maxEventId);
    return new TodoService(file, blob);
  }

  // Schedule a debounced, atomic write-through of the current state.
  private persist(): void {
    this.file.save({
      schema: CURRENT_SCHEMA,
      items: this.items,
      events: this.log,
      logs: this.logs,
    });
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

  async list(): Promise<Item[]> {
    return clone(this.items);
  }

  async get(id: string): Promise<Item | null> {
    const it = this.items.find((x) => x.id === id);
    return it ? clone(it) : null;
  }

  async events(itemId: string): Promise<ItemEvent[]> {
    return clone(this.log.filter((e) => e.itemId === itemId));
  }

  async create(input: NewItem): Promise<Item> {
    const at = now();
    const item: Item = {
      ...clone(input),
      id: newString(),
      createdAt: at,
      updatedAt: at,
    };
    this.guardParent(item.id, item.parentId);
    this.items.push(item);
    this.log.push(...diffItem(null, item, at));
    this.persist();
    return clone(item);
  }

  async update(id: string, patch: Partial<Item>): Promise<Item> {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error(`TodoService.update: unknown item ${id}`);
    const prev = this.items[idx];
    const at = now();
    // id/createdAt are store-owned and never patched; updatedAt is stamped here.
    const next: Item = {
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
    this.items[idx] = next;
    this.log.push(...diffItem(prev, next, at));
    this.persist();
    return clone(next);
  }

  // Cascades to sub-todos (single-level), logging a `deleted` event for each.
  async remove(id: string): Promise<void> {
    const at = now();
    const removed = this.items.filter((x) => x.id === id || x.parentId === id);
    if (removed.length === 0) return;
    this.items = this.items.filter((x) => x.id !== id && x.parentId !== id);
    for (const it of removed) this.log.push(...diffItem(it, null, at));
    this.persist();
  }

  // Reorder top-level items to match `orderedIds`, keeping each parent's children
  // adjacent (mirrors MemoryStore.reorder). Ids absent from `orderedIds` keep
  // their relative order at the end.
  async reorder(orderedIds: string[]): Promise<void> {
    const rank = new Map(orderedIds.map((id, i) => [id, i]));
    const children = new Map<string, Item[]>();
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
    const out: Item[] = [];
    for (const parent of top) {
      out.push(parent);
      for (const c of children.get(parent.id) ?? []) out.push(c);
    }
    for (const it of this.items) if (!out.includes(it)) out.push(it);
    this.items = out;
    this.persist();
  }

  // Manual end-of-day archive (SPEC §5.1 / §8): move every active `done` item to
  // the archived horizon via the normal horizon mutation, so each logs a
  // `horizon` event and gets its `archivedAt` stamped (§3.3). Returns the updated
  // items so a `todaily:store-changed` push can re-sync the renderer (Phase 5).
  async archiveDone(): Promise<Item[]> {
    const doneIds = this.items
      .filter((x) => x.status === "done" && x.horizon !== "archived")
      .map((x) => x.id);
    const updated: Item[] = [];
    for (const id of doneIds) {
      updated.push(await this.update(id, { horizon: "archived" }));
    }
    return updated;
  }

  // --- Activity log (PLAN-ACTIVITY Phase B, SPEC §3.7 / §5.10) -------------
  //
  // `logs` are their own stream, separate from the item audit log: appendLog /
  // editLog / removeLog do NOT emit `ItemEvent`s. Only `create` (from a parsed
  // task) produces `created` events, which then surface in `timeline()` as
  // system messages alongside the user notes.

  // The merged, time-ordered, day-scoped view (default day = today). Main does
  // the merge via the shared pure fn so `local`/memory share the exact logic.
  async timeline(): Promise<TimelineEntry[]> {
    return buildTimeline(this.logs, this.log, this.items);
  }

  async appendLog(body: string): Promise<LogEntry> {
    const entry: LogEntry = {
      id: newString(),
      body,
      createdAt: now(),
      editedAt: null,
      deletedAt: null,
    };
    this.logs.push(entry);
    this.persist();
    return clone(entry);
  }

  async editLog(id: string, body: string): Promise<LogEntry> {
    const entry = this.logs.find((l) => l.id === id);
    if (!entry) throw new Error(`TodoService.editLog: unknown log ${id}`);
    entry.body = body;
    entry.editedAt = now();
    this.persist();
    return clone(entry);
  }

  // Physical delete for the first cut (SPEC §8): drop the entry from `logs[]`.
  // `deletedAt` stays reserved on the type for a later logical-delete switch.
  async removeLog(id: string): Promise<void> {
    const before = this.logs.length;
    this.logs = this.logs.filter((l) => l.id !== id);
    if (this.logs.length !== before) this.persist();
  }

  // Manual end-of-day (SPEC §3.7 / §5.10): export today's notes + curated events
  // to a daily-Markdown file in `dir`, then clear the day's notes from the blob,
  // leaving `items` / `events` untouched. The blob only ever holds the current
  // day's logs (this is what clears them), so dropping all of `logs` is exactly
  // "clear that day's logs". Main-only (it touches the filesystem); the renderer
  // reaches it via the `todaily:end-of-day` IPC channel (Phase C).
  async endOfDay(dir: string): Promise<ExportSummary> {
    const summary = await exportDailyLog(this.logs, this.log, this.items, dir);
    this.clearLogs();
    return summary;
  }

  // Clear the day's notes (pure mutation; the blob only holds the current day's
  // logs) without touching the filesystem — the in-memory half of `endOfDay`,
  // kept separate so tests can exercise the mutation without an export dir.
  clearLogs(): void {
    if (this.logs.length === 0) return;
    this.logs = [];
    this.persist();
  }

  // Flush any pending debounced write (call on app quit).
  flush(): Promise<void> {
    return this.file.flush();
  }
}
