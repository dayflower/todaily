// The `window.todaily` surface (SPEC#storage) — the single, typed, whitelisted seam
// the preload exposes via contextBridge. Defined here as pure TS (no electron,
// no DOM) so BOTH sides share one contract: the preload (electron/preload) types
// its bridge object against it, and the renderer's IpcStore consumes it. If the
// two ever drift, the type error surfaces at build time.

import type {
  DailyTask,
  LogEntry,
  NewTodoItem,
  TodoItem,
  WikiPage,
} from "../domain/types";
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
  WikiRef,
} from "./types";

export interface TodaiilyBridge {
  // invoke channels (renderer → main, request/response) — mirror TodoStore plus
  // the main-initiated actions.
  list(): Promise<TodoItem[]>;
  get(id: string): Promise<TodoItem | null>;
  create(input: NewTodoItem): Promise<TodoItem>;
  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem>;
  remove(id: string): Promise<void>;
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (SPEC#timeline / SPEC#timeline).
  timeline(): Promise<LogEntry[]>;
  appendLog(body: string): Promise<LogEntry>;
  logCommandRun(message: string): Promise<void>;
  editLog(id: string, body: string): Promise<LogEntry>;
  removeLog(id: string): Promise<void>;
  setLogImportant(id: string, important: boolean): Promise<LogEntry>;
  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry>;
  appendLogReply(parentId: string, body: string): Promise<LogEntry>;
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry>;
  removeLogReply(parentId: string, replyId: string): Promise<void>;
  endOfDay(): Promise<ExportSummary | null>;
  undoEndOfDay(): Promise<boolean>;

  // DailyTasks (right-pane Daily tasks list).
  listDailyTasks(): Promise<DailyTask[]>;
  getDailyTask(id: string): Promise<DailyTask | null>;
  addDailyTasks(titles: string[]): Promise<DailyTask[]>;
  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask>;
  removeDailyTask(id: string): Promise<void>;
  promoteDailyTask(id: string): Promise<TodoItem>;
  reorderDailyTasks(orderedIds: string[]): Promise<void>;

  // Daily notes (SPEC#timeline).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>;

  // Archived items, sourced from the Markdown file tree: list the index,
  // fetch one full item, restore one to the board.
  archivedRefs(): Promise<ArchivedRef[]>;
  getArchived(id: string): Promise<TodoItem | null>;
  restore(id: string): Promise<TodoItem>;

  // Settings.
  getSettings(): Promise<AppSettings>;
  setVaultRoot(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  setCommandsDir(): Promise<AppSettings>;

  // Slash commands (SPEC#commands).
  listCommands(): Promise<SlashCommand[]>;
  runCommand(name: string, args: string[]): Promise<CommandRunResult>;

  // Standalone Wiki pages (SPEC#wiki).
  getWiki(name: string): Promise<WikiPage | null>;
  saveWiki(page: WikiPage): Promise<WikiPage>;
  listWiki(): Promise<WikiRef[]>;
  searchTag(tag: string): Promise<TagSearchResult>;
  listTags(): Promise<TagCount[]>;
  renameWiki(from: string, page: WikiPage): Promise<WikiPage>;
  removeWiki(name: string): Promise<void>;

  // Working-day session.
  startDay(): Promise<string | null>;
  getSessionState(): Promise<SessionState>;
  dailyLogExists(): Promise<boolean>;

  // send channels (main → renderer), each a subscription returning an
  // unsubscribe fn so React effects can clean up without leaking listeners.
  onFocusCapture(cb: () => void): () => void;
  onOpenSettings(cb: () => void): () => void;
  onStoreChanged(cb: () => void): () => void;
  onHistoryState(cb: (state: HistoryState) => void): () => void;
}
