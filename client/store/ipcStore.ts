// IpcStore — the renderer's TodoClient for `ipc` mode.
//
// Each method is a one-liner over `window.todaily.*` (the preload bridge, SPEC#storage);
// the Electron main process owns persistence, diffing, events, and atomic writes
// (the authoritative TodoService, Phase 4). This is the seam from Phase 2 finally
// connected to main — swapping MemoryStore for this in selectStore() is the only
// renderer-facing change (SPEC#storage).

import type {
  DailyTask,
  LogEntry,
  NewTodoItem,
  TodoItem,
  WikiPage,
} from "../domain/types";
import type { TodaiilyBridge } from "./ipcBridge";
import type {
  AppSettings,
  ArchivedRef,
  CommandRunResult,
  ExportSummary,
  HistoryState,
  SessionState,
  SlashCommand,
  TagCount,
  TagSearchResult,
  TodoClient,
  WikiRef,
} from "./types";

// The preload exposes exactly this surface; nothing else from main is reachable
// (no raw ipcRenderer — security baseline, SPEC#persistence). Optional so a non-Electron host
// (a stray browser build) fails loudly rather than at type-check time.
declare global {
  interface Window {
    todaily?: TodaiilyBridge;
    /** The OS platform string (`process.platform`), exposed by the preload. */
    todailyPlatform?: string;
  }
}

// Resolve the bridge or throw a clear error — reached only if `ipc` mode runs
// outside Electron (no preload), which is a build/config mistake.
function bridge(): TodaiilyBridge {
  const api = window.todaily;
  if (!api) {
    throw new Error(
      "IpcStore: window.todaily is missing — `ipc` mode requires the Electron preload bridge.",
    );
  }
  return api;
}

export class IpcStore implements TodoClient {
  readonly hasFileSystem = true;
  // The only store with an OS folder picker, so the Vault / Commands paths are
  // editable here (the `http` store fixes them from env vars).
  readonly pathsEditable = true;
  list(): Promise<TodoItem[]> {
    return bridge().list();
  }
  get(id: string): Promise<TodoItem | null> {
    return bridge().get(id);
  }
  create(input: NewTodoItem): Promise<TodoItem> {
    return bridge().create(input);
  }
  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem> {
    return bridge().update(id, patch);
  }
  remove(id: string): Promise<void> {
    return bridge().remove(id);
  }
  reorder(orderedIds: string[]): Promise<void> {
    return bridge().reorder(orderedIds);
  }
  // Activity log (SPEC#timeline / SPEC#timeline) — pass-throughs over the
  // bridge.
  timeline(): Promise<LogEntry[]> {
    return bridge().timeline();
  }
  appendLog(body: string): Promise<LogEntry> {
    return bridge().appendLog(body);
  }
  logCommandRun(message: string): Promise<void> {
    return bridge().logCommandRun(message);
  }
  editLog(id: string, body: string): Promise<LogEntry> {
    return bridge().editLog(id, body);
  }
  removeLog(id: string): Promise<void> {
    return bridge().removeLog(id);
  }
  setLogImportant(id: string, important: boolean): Promise<LogEntry> {
    return bridge().setLogImportant(id, important);
  }
  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry> {
    return bridge().setLogReplyImportant(parentId, replyId, important);
  }
  appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    return bridge().appendLogReply(parentId, body);
  }
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry> {
    return bridge().editLogReply(parentId, replyId, body);
  }
  removeLogReply(parentId: string, replyId: string): Promise<void> {
    return bridge().removeLogReply(parentId, replyId);
  }
  endOfDay(): Promise<ExportSummary | null> {
    return bridge().endOfDay();
  }
  undoEndOfDay(): Promise<boolean> {
    return bridge().undoEndOfDay();
  }
  // DailyTasks (right-pane Daily tasks list) — pass-throughs over the bridge.
  listDailyTasks(): Promise<DailyTask[]> {
    return bridge().listDailyTasks();
  }
  getDailyTask(id: string): Promise<DailyTask | null> {
    return bridge().getDailyTask(id);
  }
  addDailyTasks(titles: string[]): Promise<DailyTask[]> {
    return bridge().addDailyTasks(titles);
  }
  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask> {
    return bridge().updateDailyTask(id, patch);
  }
  removeDailyTask(id: string): Promise<void> {
    return bridge().removeDailyTask(id);
  }
  promoteDailyTask(id: string): Promise<TodoItem> {
    return bridge().promoteDailyTask(id);
  }
  reorderDailyTasks(orderedIds: string[]): Promise<void> {
    return bridge().reorderDailyTasks(orderedIds);
  }
  // Daily notes (SPEC#timeline) — pass-throughs over the bridge.
  getDailyNotes(): Promise<string> {
    return bridge().getDailyNotes();
  }
  saveDailyNotes(body: string): Promise<string> {
    return bridge().saveDailyNotes(body);
  }
  // Archived items, sourced from the file tree.
  archivedRefs(): Promise<ArchivedRef[]> {
    return bridge().archivedRefs();
  }
  getArchived(id: string): Promise<TodoItem | null> {
    return bridge().getArchived(id);
  }
  restore(id: string): Promise<TodoItem> {
    return bridge().restore(id);
  }
  // Settings.
  getSettings(): Promise<AppSettings> {
    return bridge().getSettings();
  }
  setVaultRoot(): Promise<AppSettings> {
    return bridge().setVaultRoot();
  }
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return bridge().updateSettings(patch);
  }
  setCommandsDir(): Promise<AppSettings> {
    return bridge().setCommandsDir();
  }
  // Slash commands (SPEC#commands).
  listCommands(): Promise<SlashCommand[]> {
    return bridge().listCommands();
  }
  runCommand(name: string, args: string[]): Promise<CommandRunResult> {
    return bridge().runCommand(name, args);
  }
  // Standalone Wiki pages (SPEC#wiki).
  getWiki(name: string): Promise<WikiPage | null> {
    return bridge().getWiki(name);
  }
  saveWiki(page: WikiPage): Promise<WikiPage> {
    return bridge().saveWiki(page);
  }
  listWiki(): Promise<WikiRef[]> {
    return bridge().listWiki();
  }
  searchTag(tag: string): Promise<TagSearchResult> {
    return bridge().searchTag(tag);
  }
  listTags(): Promise<TagCount[]> {
    return bridge().listTags();
  }
  renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    return bridge().renameWiki(from, page);
  }
  removeWiki(name: string): Promise<void> {
    return bridge().removeWiki(name);
  }
  // Working-day session.
  startDay(): Promise<string | null> {
    return bridge().startDay();
  }
  getSessionState(): Promise<SessionState> {
    return bridge().getSessionState();
  }
  dailyLogExists(): Promise<boolean> {
    return bridge().dailyLogExists();
  }
  // Re-sync trigger for main-initiated mutations (SPEC#storage).
  subscribe(onChange: () => void): () => void {
    return bridge().onStoreChanged(onChange);
  }
  // Global quick-capture hotkey ping (SPEC#storage).
  onFocusCapture(onCapture: () => void): () => void {
    return bridge().onFocusCapture(onCapture);
  }
  // App-menu "Settings…" ping (SPEC#storage).
  onOpenSettings(onOpen: () => void): () => void {
    return bridge().onOpenSettings(onOpen);
  }
  // Back / forward availability pushed by main on every navigation (SPEC#layout).
  onHistoryState(onState: (state: HistoryState) => void): () => void {
    return bridge().onHistoryState(onState);
  }
}
