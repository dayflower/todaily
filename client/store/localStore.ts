// LocalStore — localStorage-backed demo store (SPEC#storage).
//
// The GitHub Pages demo (notes/MULTI-TARGET.ja.md, phase C): a working SPA with
// no server, no vault, no Electron. It is `MemoryStore` plus localStorage
// persistence — the same shared pure core (client/domain/storeCore.ts) the
// Electron main process uses, so "same behavior in every mode" holds by
// construction. The only differences from MemoryStore are: the core's `persist`
// writes the day's working set to a namespaced localStorage key (instead of a
// no-op), the constructor reloads that blob on startup (seeding from mock data on
// first run), and the Wiki/settings mutations the core doesn't own re-save
// explicitly. Selected when `TODAILY_STORAGE=local` (client/store/index.ts).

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

// Namespaced localStorage key for the whole demo blob. The `:v1` suffix lets a
// future schema change start fresh rather than choke on an old shape.
const STORAGE_KEY = "todaily:demo:v1";

// What we round-trip through localStorage. Mirrors the Electron JSON store's
// persisted set: the day's working streams + `sessionStartedAt`, plus the Wiki
// pages (file-tree-backed in Electron, in-memory here) and the renderer-owned
// settings. `lastSessionDay` and `undoSnapshot` are deliberately excluded
// (StoreState marks them NOT persisted) — so a reload behaves like a relaunch.
interface PersistedBlob {
  items: TaskItem[];
  logs: LogEntry[];
  meetings: MeetingItem[];
  notes: string;
  sessionStartedAt: string | null;
  wikis: [string, WikiPage][];
  wikiUpdatedAt: [string, string][];
  settings: AppSettings;
}

export class LocalStore implements TodoClient {
  readonly hasFileSystem = false;
  // No filesystem, so no editable folders (the Settings sections are hidden).
  readonly pathsEditable = false;
  // Same shape as MemoryStore: the shared working set + the pure mutation core
  // over it. Here `persist` flushes to localStorage instead of being a no-op.
  private readonly state: StoreState;
  private readonly core: StoreCore;
  private wikis = new Map<string, WikiPage>();
  private wikiUpdatedAt = new Map<string, string>();
  // Renderer-owned preferences (e.g. `enterToSend`). No filesystem, so
  // `vaultRoot` is always null.
  private settings: AppSettings = { vaultRoot: null, enterToSend: true };

  constructor() {
    const loaded = this.load();
    this.state = loaded ?? {
      items: clone(seedItems),
      logs: [],
      meetings: [],
      notes: "",
      sessionStartedAt: null,
      lastSessionDay: null,
      undoSnapshot: null,
    };
    this.core = new StoreCore(this.state, () => this.save());
    // First run (nothing stored yet): seed from mock data and write it through so
    // a reload reads back the same demo content.
    if (loaded === null) this.save();
  }

  // --- localStorage persistence --------------------------------------------

  // Read + rehydrate the blob. Returns null when there's nothing stored or the
  // blob is unreadable (corrupt / older schema) — the caller then seeds. Wikis
  // and settings are restored as a side effect; only the StoreState is returned
  // (the session-only fields reset to null, matching a relaunch).
  private load(): StoreState | null {
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      console.warn("LocalStore: failed to read localStorage", err);
      return null;
    }
    if (raw === null) return null;
    try {
      const blob = JSON.parse(raw) as PersistedBlob;
      this.wikis = new Map(blob.wikis ?? []);
      this.wikiUpdatedAt = new Map(blob.wikiUpdatedAt ?? []);
      this.settings = { ...blob.settings, vaultRoot: null };
      return {
        items: blob.items ?? [],
        logs: blob.logs ?? [],
        meetings: blob.meetings ?? [],
        notes: blob.notes ?? "",
        sessionStartedAt: blob.sessionStartedAt ?? null,
        lastSessionDay: null,
        undoSnapshot: null,
      };
    } catch (err) {
      console.warn("LocalStore: ignoring unreadable saved data", err);
      return null;
    }
  }

  // Flush the persisted set. Injected as the core's `persist`, so every shared
  // mutation calls it; Wiki/settings mutations call it explicitly. A write
  // failure (quota / private mode) is logged but never thrown — the in-memory
  // store keeps working.
  private save(): void {
    const blob: PersistedBlob = {
      items: this.state.items,
      logs: this.state.logs,
      meetings: this.state.meetings,
      notes: this.state.notes,
      sessionStartedAt: this.state.sessionStartedAt,
      wikis: [...this.wikis],
      wikiUpdatedAt: [...this.wikiUpdatedAt],
      settings: this.settings,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(blob));
    } catch (err) {
      console.warn("LocalStore: failed to persist to localStorage", err);
    }
  }

  // --- Shared mutations — delegated to the core (parity with the main store) ---
  // The core's `persist` (→ this.save) flushes after each, so nothing extra here.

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
    throw new Error("LocalStore.restore: no vault in the demo");
  }

  // Settings — no filesystem, so no configurable vault root, but the
  // renderer-owned preferences (e.g. `enterToSend`) round-trip via localStorage.
  async getSettings(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async setVaultRoot(): Promise<AppSettings> {
    return { ...this.settings };
  }
  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = { ...this.settings, ...patch, vaultRoot: null };
    this.save();
    return { ...this.settings };
  }
  // No filesystem in the demo, so there's no commands directory to pick.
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

  // Standalone Wiki pages (SPEC#wiki) — kept in memory (no vault) and persisted
  // to localStorage, mirroring the file-backed TodoService (body + tags +
  // comments). The day-log milestones are recorded through the shared core,
  // exactly like the main facade does. The Wiki Map isn't on the core's persist
  // path, so each mutation re-saves explicitly.
  async getWiki(name: string): Promise<WikiPage | null> {
    const page = this.wikis.get(name);
    return page === undefined ? null : clone(page);
  }
  async saveWiki(page: WikiPage): Promise<WikiPage> {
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
    this.save();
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
    this.save();
    return clone(page);
  }
  async removeWiki(name: string): Promise<void> {
    const existed = this.wikis.has(name);
    this.wikis.delete(name);
    this.wikiUpdatedAt.delete(name);
    if (existed) this.core.logWikiDeleted(name);
    this.save();
  }

  // No filesystem in the demo, so there's never a daily file to overwrite.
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
  // No global hotkey in the browser demo — nothing to subscribe to.
  onFocusCapture(_onCapture: () => void): () => void {
    return () => {};
  }
}
