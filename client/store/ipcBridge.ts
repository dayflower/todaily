// The `window.todaily` surface (SPEC#storage) — the single, typed, whitelisted seam
// the preload exposes via contextBridge. Defined here as pure TS (no electron,
// no DOM) so BOTH sides share one contract: the preload (electron/preload) types
// its bridge object against it, and the renderer's IpcStore consumes it. If the
// two ever drift, the type error surfaces at build time.

import type {
  LogEntry,
  MeetingItem,
  NewTaskItem,
  TaskItem,
  WikiPage,
} from "../domain/types";
import type {
  AppSettings,
  ArchivedRef,
  CommandRunResult,
  ExportSummary,
  SessionState,
  SlashCommand,
  TagCount,
  TagSearchResult,
  WikiRef,
} from "./types";

export interface TodaiilyBridge {
  // invoke channels (renderer → main, request/response) — mirror TodoStore plus
  // the main-initiated actions.
  list(): Promise<TaskItem[]>;
  get(id: string): Promise<TaskItem | null>;
  create(input: NewTaskItem): Promise<TaskItem>;
  update(id: string, patch: Partial<TaskItem>): Promise<TaskItem>;
  remove(id: string): Promise<void>;
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (SPEC#timeline / SPEC#timeline).
  timeline(): Promise<LogEntry[]>;
  appendLog(body: string): Promise<LogEntry>;
  logCommandRun(message: string): Promise<void>;
  editLog(id: string, body: string): Promise<LogEntry>;
  removeLog(id: string): Promise<void>;
  appendLogReply(parentId: string, body: string): Promise<LogEntry>;
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry>;
  removeLogReply(parentId: string, replyId: string): Promise<void>;
  endOfDay(): Promise<ExportSummary | null>;
  undoEndOfDay(): Promise<boolean>;

  // Meetings (right-pane Meetings list).
  listMeetings(): Promise<MeetingItem[]>;
  getMeeting(id: string): Promise<MeetingItem | null>;
  addMeetings(titles: string[]): Promise<MeetingItem[]>;
  updateMeeting(id: string, patch: Partial<MeetingItem>): Promise<MeetingItem>;
  removeMeeting(id: string): Promise<void>;
  reorderMeetings(orderedIds: string[]): Promise<void>;

  // Daily notes (SPEC#timeline).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>;

  // Archived items, sourced from the Markdown file tree: list the index,
  // fetch one full item, restore one to the board.
  archivedRefs(): Promise<ArchivedRef[]>;
  getArchived(id: string): Promise<TaskItem | null>;
  restore(id: string): Promise<TaskItem>;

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
  onStoreChanged(cb: () => void): () => void;
  onExternalChange(cb: () => void): () => void;
}
