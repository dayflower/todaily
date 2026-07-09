// InMemoryClientBase — the shared body of the two no-vault TodoClient stores.
//
// MemoryStore (test/dev) and LocalStore (the GitHub Pages demo) are the same
// store with one difference: where the day's working set gets flushed. Both hold
// it in memory and delegate every shared mutation to the same pure core the
// Electron main process uses (client/domain/storeCore.ts), so "same behavior in
// every mode" holds by construction. The only seam is `persist()`: a no-op in
// MemoryStore, a localStorage write in LocalStore. Everything that has no vault
// — Wiki pages kept in a Map, the no-filesystem fallbacks (archived / commands /
// daily file), and the in-memory settings — lives here so the two concrete
// stores stay in lock-step.

import {
  tagsChanged,
  toItemSystemEntry,
  wikiStarEntry,
  wikiTagsEntry,
} from "../domain/events";
import { StoreCore, type StoreState } from "../domain/storeCore";
import type { DailyTask, LogEntry, TodoItem, WikiPage } from "../domain/types";
import { clone, localDayKey, now } from "../domain/util";
import type {
  AppSettings,
  ArchivedRef,
  CommandRunResult,
  ExportSummary,
  NewTodoItem,
  SessionState,
  SlashCommand,
  TagCount,
  TagSearchResult,
  TodoClient,
  WikiRef,
} from "./types";

export abstract class InMemoryClientBase implements TodoClient {
  readonly hasFileSystem = false;
  // No filesystem, so no editable folders (the Settings sections are hidden).
  readonly pathsEditable = false;
  // The shared working set + the pure mutation core over it. The core's `persist`
  // is wired to this class's overridable `persist()`. Held by reference so the
  // session-only fields (`lastSessionDay`) the core's `clearDay` doesn't own stay
  // reachable here.
  protected readonly state: StoreState;
  protected readonly core: StoreCore;
  // Standalone Wiki pages, keyed by name (SPEC#wiki). In-memory only — no vault,
  // so no file; the filename-is-identity model still holds in spirit.
  protected wikis = new Map<string, WikiPage>();
  // Per-page last-write time (the file-backed store reads mtime; in memory there
  // is none, so track it here to back `listWiki`'s `updatedAt`).
  protected wikiUpdatedAt = new Map<string, string>();
  // Renderer-owned preferences (e.g. `enterToSend`). No filesystem, so
  // `vaultRoot` is always null.
  protected settings: AppSettings = { vaultRoot: null, enterToSend: true };

  protected constructor(state: StoreState) {
    this.state = state;
    this.core = new StoreCore(this.state, () => this.persist());
  }

  // Flush the persisted set. A no-op by default (MemoryStore never writes);
  // LocalStore overrides it to write through to localStorage. Injected as the
  // core's `persist`, so every shared mutation calls it; the Wiki/settings
  // mutations the core doesn't own call it explicitly below.
  protected persist(): void {}

  // --- Shared mutations — delegated to the core (parity with the main store) ---

  list(): Promise<TodoItem[]> {
    return this.core.list();
  }
  get(id: string): Promise<TodoItem | null> {
    return this.core.get(id);
  }
  create(input: NewTodoItem): Promise<TodoItem> {
    return this.core.create(input);
  }
  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem> {
    return this.core.update(id, patch);
  }
  remove(id: string): Promise<void> {
    return this.core.remove(id);
  }
  reorder(orderedIds: string[]): Promise<void> {
    return this.core.reorder(orderedIds);
  }

  timeline(): Promise<LogEntry[]> {
    return this.core.timeline();
  }
  appendLog(body: string): Promise<LogEntry> {
    return this.core.appendLog(body);
  }
  logCommandRun(message: string): Promise<void> {
    return this.core.logCommandRun(message);
  }
  editLog(id: string, body: string): Promise<LogEntry> {
    return this.core.editLog(id, body);
  }
  removeLog(id: string): Promise<void> {
    return this.core.removeLog(id);
  }
  setLogImportant(id: string, important: boolean): Promise<LogEntry> {
    return this.core.setLogImportant(id, important);
  }
  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry> {
    return this.core.setLogReplyImportant(parentId, replyId, important);
  }
  appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    return this.core.appendLogReply(parentId, body);
  }
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry> {
    return this.core.editLogReply(parentId, replyId, body);
  }
  removeLogReply(parentId: string, replyId: string): Promise<void> {
    return this.core.removeLogReply(parentId, replyId);
  }

  listDailyTasks(): Promise<DailyTask[]> {
    return this.core.listDailyTasks();
  }
  getDailyTask(id: string): Promise<DailyTask | null> {
    return this.core.getDailyTask(id);
  }
  addDailyTasks(titles: string[]): Promise<DailyTask[]> {
    return this.core.addDailyTasks(titles);
  }
  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask> {
    return this.core.updateDailyTask(id, patch);
  }
  removeDailyTask(id: string): Promise<void> {
    return this.core.removeDailyTask(id);
  }
  promoteDailyTask(id: string): Promise<TodoItem> {
    return this.core.promoteDailyTask(id);
  }
  reorderDailyTasks(orderedIds: string[]): Promise<void> {
    return this.core.reorderDailyTasks(orderedIds);
  }

  getDailyNotes(): Promise<string> {
    return this.core.getDailyNotes();
  }
  saveDailyNotes(body: string): Promise<string> {
    return this.core.saveDailyNotes(body);
  }

  startDay(): Promise<string | null> {
    return this.core.startDay();
  }
  getSessionState(): Promise<SessionState> {
    return this.core.getSessionState();
  }
  undoEndOfDay(): Promise<boolean> {
    return this.core.undoEndOfDay();
  }

  // --- Cross-cutting tag queries — everything is already in memory here -----
  //
  // The core matches/counts items, dailyTasks, and log notes; the Wiki pages live
  // in this store's Map, so they are supplied as the caller-side hits.

  async searchTag(tag: string): Promise<TagSearchResult> {
    const want = tag.toLowerCase();
    const wiki: WikiRef[] = [...this.wikis.entries()]
      .filter(([, page]) => page.tags.some((t) => t.toLowerCase() === want))
      .map(([name, page]) => ({
        name,
        updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
        starred: page.starred === true,
      }));
    return this.core.searchTag(tag, wiki);
  }

  async listTags(): Promise<TagCount[]> {
    const wikiTagLists = [...this.wikis.values()].map((p) => p.tags);
    return this.core.listTags(wikiTagLists);
  }

  // --- No vault: archived items live in the Markdown file tree --------------
  async archivedRefs(): Promise<ArchivedRef[]> {
    return [];
  }
  async getArchived(_id: string): Promise<TodoItem | null> {
    return null;
  }
  // No vault to restore from. The concrete stores name themselves in the error.
  abstract restore(id: string): Promise<TodoItem>;

  // Settings (Phase 5.1) — no filesystem, so no configurable vault root, but the
  // renderer-owned preferences (e.g. `enterToSend`) round-trip in memory.
  async getSettings(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async setVaultRoot(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = { ...this.settings, ...patch, vaultRoot: null };
    this.persist();
    return { ...this.settings };
  }
  // No filesystem here, so there's no commands directory to pick.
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
  // file-backed TodoService (body + tags + comments). The day-log milestones are
  // recorded through the shared core, exactly like the main facade does. The Wiki
  // Map isn't on the core's persist path, so each mutation re-persists explicitly.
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
    if (existed) {
      const twins = [];
      if (tagsChanged(prev.tags, page.tags))
        twins.push(wikiTagsEntry(page.name, page.tags, now()));
      if (Boolean(prev.starred) !== Boolean(page.starred))
        twins.push(wikiStarEntry(page.name, page.starred === true, now()));
      for (const e of twins) this.core.pushSystemLog(e);
      if (twins.length)
        toStore = {
          ...page,
          logs: [...page.logs, ...twins.map(toItemSystemEntry)],
        };
    }
    this.wikis.set(page.name, clone(toStore));
    this.wikiUpdatedAt.set(page.name, now());
    if (!existed) this.core.logWikiCreated(page.name);
    this.persist();
    return clone(toStore);
  }
  async listWiki(): Promise<WikiRef[]> {
    return [...this.wikis.entries()].map(([name, page]) => ({
      name,
      updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
      starred: page.starred === true,
    }));
  }

  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    if (page.name !== from && this.wikis.has(page.name))
      throw new Error("wiki-rename-conflict");
    this.wikis.delete(from);
    this.wikiUpdatedAt.delete(from);
    this.wikis.set(page.name, clone(page));
    this.wikiUpdatedAt.set(page.name, now());
    this.persist();
    return clone(page);
  }
  async removeWiki(name: string): Promise<void> {
    // Log a `wiki.deleted` milestone only when the page existed (parity with
    // TodoService, which guards on the file existing).
    const existed = this.wikis.has(name);
    this.wikis.delete(name);
    this.wikiUpdatedAt.delete(name);
    if (existed) this.core.logWikiDeleted(name);
    this.persist();
  }

  // No filesystem here, so there's never a daily file to overwrite.
  async dailyLogExists(): Promise<boolean> {
    return false;
  }

  // Clear the day's streams (the core owns this) but skip the daily-Markdown
  // export — there's no filesystem to write to, so this resolves to `null`
  // (SPEC#storage). The undo snapshot is captured first (via the core), and the
  // finalized working day is recorded so a same-day `Start day` stays disabled.
  // `clearDay` flushes via the core's persist; `lastSessionDay` is not persisted.
  async endOfDay(): Promise<ExportSummary | null> {
    this.core.captureUndoSnapshot();
    this.state.lastSessionDay = localDayKey(
      this.state.sessionStartedAt
        ? new Date(this.state.sessionStartedAt)
        : new Date(),
    );
    this.core.clearDay();
    return null;
  }

  // Nothing mutates this store from the outside, so there is nothing to notify.
  subscribe(_onChange: () => void): () => void {
    return () => {};
  }
  // No global hotkey without the Electron main process — nothing to subscribe to.
  onFocusCapture(_onCapture: () => void): () => void {
    return () => {};
  }
  // No app menu without the Electron main process — nothing to subscribe to.
  onOpenSettings(_onOpen: () => void): () => void {
    return () => {};
  }
  // No Electron main process, so no navigation-history push — the flags stay
  // `{ false, false }` (the ‹ / › chevrons render disabled).
  onHistoryState(): () => void {
    return () => {};
  }
}
