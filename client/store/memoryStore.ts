// In-memory TodoClient — the test/dev/demo store.
//
// Holds the day's working set in memory (seeded from client/mock/data.ts) and
// delegates every shared mutation to the same pure core the Electron main
// process uses (client/domain/storeCore.ts), so "same behavior in every mode"
// holds by construction. The core's `persist` is a no-op here — nothing is
// written, and nothing mutates the store from the outside, so `subscribe` is a
// no-op too. What's left in this file is the part that has no vault: Wiki pages
// kept in a Map, the no-filesystem fallbacks (archived / commands / daily file),
// and the in-memory settings.

import {
  tagsChanged,
  toItemSystemEntry,
  wikiTagsEntry,
} from "../domain/events";
import { StoreCore, type StoreState } from "../domain/storeCore";
import type {
  LogEntry,
  MeetingItem,
  TaskItem,
  WikiPage,
} from "../domain/types";
import { clone, localDayKey, now } from "../domain/util";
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
  readonly hasFileSystem = false;
  // No filesystem, so no editable folders (the Settings sections are hidden).
  readonly pathsEditable = false;
  // The shared working set + the pure mutation core over it (persist is a no-op:
  // memory mode never writes). Held by reference so this class can read/clear the
  // session-only fields (`lastSessionDay`) the core's `clearDay` doesn't own.
  private readonly state: StoreState;
  private readonly core: StoreCore;
  // Standalone Wiki pages, keyed by name (SPEC#wiki). In-memory only — no vault,
  // so no file; the filename-is-identity model still holds in spirit.
  private wikis = new Map<string, WikiPage>();
  // Per-page last-write time (the file-backed store reads mtime; in memory there
  // is none, so track it here to back `listWiki`'s `updatedAt`).
  private wikiUpdatedAt = new Map<string, string>();

  constructor(seed: TaskItem[] = seedItems) {
    this.state = {
      items: clone(seed),
      logs: [],
      meetings: [],
      notes: "",
      sessionStartedAt: null,
      lastSessionDay: null,
      undoSnapshot: null,
    };
    this.core = new StoreCore(this.state, () => {});
  }

  // --- Shared mutations — delegated to the core (parity with the main store) ---

  list(): Promise<TaskItem[]> {
    return this.core.list();
  }
  get(id: string): Promise<TaskItem | null> {
    return this.core.get(id);
  }
  create(input: NewTaskItem): Promise<TaskItem> {
    return this.core.create(input);
  }
  update(id: string, patch: Partial<TaskItem>): Promise<TaskItem> {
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

  listMeetings(): Promise<MeetingItem[]> {
    return this.core.listMeetings();
  }
  getMeeting(id: string): Promise<MeetingItem | null> {
    return this.core.getMeeting(id);
  }
  addMeetings(titles: string[]): Promise<MeetingItem[]> {
    return this.core.addMeetings(titles);
  }
  updateMeeting(id: string, patch: Partial<MeetingItem>): Promise<MeetingItem> {
    return this.core.updateMeeting(id, patch);
  }
  removeMeeting(id: string): Promise<void> {
    return this.core.removeMeeting(id);
  }
  reorderMeetings(orderedIds: string[]): Promise<void> {
    return this.core.reorderMeetings(orderedIds);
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
  // The core matches/counts items, meetings, and log notes; the Wiki pages live
  // in this store's Map, so they are supplied as the caller-side hits.

  async searchTag(tag: string): Promise<TagSearchResult> {
    const want = tag.toLowerCase();
    const wiki: WikiRef[] = [...this.wikis.entries()]
      .filter(([, page]) => page.tags.some((t) => t.toLowerCase() === want))
      .map(([name]) => ({
        name,
        updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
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
  // file-backed TodoService (body + tags + comments). The day-log milestones are
  // recorded through the shared core, exactly like the main facade does.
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
      const tagEntry = wikiTagsEntry(page.name, page.tags, now());
      this.core.pushSystemLog(tagEntry);
      toStore = { ...page, logs: [...page.logs, toItemSystemEntry(tagEntry)] };
    }
    this.wikis.set(page.name, clone(toStore));
    this.wikiUpdatedAt.set(page.name, now());
    if (!existed) this.core.logWikiCreated(page.name);
    return clone(toStore);
  }
  async listWiki(): Promise<WikiRef[]> {
    return [...this.wikis.keys()].map((name) => ({
      name,
      updatedAt: this.wikiUpdatedAt.get(name) ?? now(),
    }));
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
    if (existed) this.core.logWikiDeleted(name);
  }

  // No filesystem in memory mode, so there's never a daily file to overwrite.
  async dailyLogExists(): Promise<boolean> {
    return false;
  }

  // Clear the day's streams (the core owns this) but skip the daily-Markdown
  // export — there's no filesystem to write to, so this resolves to `null`
  // (SPEC#storage). The undo snapshot is captured first (via the core), and the
  // finalized working day is recorded so a same-day `Start day` stays disabled.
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
}
