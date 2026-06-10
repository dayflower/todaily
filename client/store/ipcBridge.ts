// The `window.todaily` surface (SPEC §6.3) — the single, typed, whitelisted seam
// the preload exposes via contextBridge. Defined here as pure TS (no electron,
// no DOM) so BOTH sides share one contract: the preload (electron/preload) types
// its bridge object against it, and the renderer's IpcStore consumes it. If the
// two ever drift, the type error surfaces at build time.

import type {
  Item,
  LogEntry,
  Meeting,
  NewItem,
  WikiPage,
} from "../domain/types";
import type {
  AppSettings,
  ArchivedRef,
  ExportSummary,
  SessionState,
  TagCount,
  TagSearchResult,
  WikiRef,
} from "./types";

export interface TodaiilyBridge {
  // invoke channels (renderer → main, request/response) — mirror TodoStore plus
  // the main-initiated actions.
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  create(input: NewItem): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item>;
  remove(id: string): Promise<void>;
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (PLAN-ACTIVITY, SPEC §3.7 / §5.10).
  timeline(): Promise<LogEntry[]>;
  appendLog(body: string): Promise<LogEntry>;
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
  listMeetings(): Promise<Meeting[]>;
  getMeeting(id: string): Promise<Meeting | null>;
  addMeetings(titles: string[]): Promise<Meeting[]>;
  updateMeeting(id: string, patch: Partial<Meeting>): Promise<Meeting>;
  removeMeeting(id: string): Promise<void>;

  // Daily notes (PLAN-DAILY-NOTES, SPEC §3.7).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>;

  // Archived items, sourced from the Markdown file tree (PLAN-FILE-STORAGE
  // Phase 6): list the index, fetch one full item, restore one to the board.
  archivedRefs(): Promise<ArchivedRef[]>;
  getArchived(id: string): Promise<Item | null>;
  restore(id: string): Promise<Item>;

  // Settings (PLAN-FILE-STORAGE Phase 5.1).
  getSettings(): Promise<AppSettings>;
  setVaultRoot(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;

  // Standalone Wiki pages (SPEC §6.7).
  getWiki(name: string): Promise<WikiPage | null>;
  saveWiki(page: WikiPage): Promise<WikiPage>;
  listWiki(): Promise<WikiRef[]>;
  searchTag(tag: string): Promise<TagSearchResult>;
  listTags(): Promise<TagCount[]>;
  renameWiki(from: string, page: WikiPage): Promise<WikiPage>;
  removeWiki(name: string): Promise<void>;

  // Working-day session (PLAN-WORKDAY).
  startDay(): Promise<string | null>;
  getSessionState(): Promise<SessionState>;
  dailyLogExists(): Promise<boolean>;

  // send channels (main → renderer), each a subscription returning an
  // unsubscribe fn so React effects can clean up without leaking listeners.
  onFocusCapture(cb: () => void): () => void;
  onStoreChanged(cb: () => void): () => void;
  onExternalChange(cb: () => void): () => void;
}
