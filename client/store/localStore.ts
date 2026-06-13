// LocalStore — localStorage-backed demo store (SPEC §6.4).
//
// **Currently spec'd out** (PLAN-ELECTRON Phase 2 / §10): the GitHub Pages demo
// is not built yet, so this is a compile-only stub that marks the seam. When the
// demo is revived it becomes the real thing — same shared `curatedEvents` /
// event-append logic as the main `service`, persisting the JSON blob to a
// namespaced localStorage key. Until then selectStore() never returns it.

import type {
  AppSettings,
  ArchivedRef,
  ExportSummary,
  LogEntry,
  MeetingItem,
  NewTaskItem,
  SessionState,
  TagCount,
  TagSearchResult,
  TaskItem,
  TodoClient,
  WikiPage,
  WikiRef,
} from "./types";

const SPEC_OUT =
  "LocalStore is spec'd out (SPEC §6.4) — the localStorage demo is not built yet.";

export class LocalStore implements TodoClient {
  list(): Promise<TaskItem[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  get(_id: string): Promise<TaskItem | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  create(_input: NewTaskItem): Promise<TaskItem> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  update(_id: string, _patch: Partial<TaskItem>): Promise<TaskItem> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  remove(_id: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  reorder(_orderedIds: string[]): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // Archived items + settings (PLAN-FILE-STORAGE) — spec'd out with the demo.
  archivedRefs(): Promise<ArchivedRef[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  getArchived(_id: string): Promise<TaskItem | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  restore(_id: string): Promise<TaskItem> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  getSettings(): Promise<AppSettings> {
    return Promise.resolve({ vaultRoot: null, enterToSend: true });
  }
  setVaultRoot(): Promise<AppSettings> {
    return Promise.resolve({ vaultRoot: null, enterToSend: true });
  }
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return Promise.resolve({ vaultRoot: null, enterToSend: true, ...patch });
  }
  // Standalone Wiki pages (SPEC §6.7) — spec'd out with the rest of the demo.
  getWiki(_name: string): Promise<WikiPage | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  saveWiki(_page: WikiPage): Promise<WikiPage> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  listWiki(): Promise<WikiRef[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  searchTag(_tag: string): Promise<TagSearchResult> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  listTags(): Promise<TagCount[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  renameWiki(_from: string, _page: WikiPage): Promise<WikiPage> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  removeWiki(_name: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // Activity log (SPEC §3.7 / §5.10) — spec'd out with the rest of the demo.
  timeline(): Promise<LogEntry[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  appendLog(_body: string): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  editLog(_id: string, _body: string): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  removeLog(_id: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  appendLogReply(_parentId: string, _body: string): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  editLogReply(
    _parentId: string,
    _replyId: string,
    _body: string,
  ): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  removeLogReply(_parentId: string, _replyId: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // Meetings (right-pane Meetings list) — spec'd out with the rest of the demo.
  listMeetings(): Promise<MeetingItem[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  getMeeting(_id: string): Promise<MeetingItem | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  addMeetings(_titles: string[]): Promise<MeetingItem[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  updateMeeting(
    _id: string,
    _patch: Partial<MeetingItem>,
  ): Promise<MeetingItem> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  removeMeeting(_id: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // Daily notes (PLAN-DAILY-NOTES) — spec'd out with the rest of the demo.
  getDailyNotes(): Promise<string> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  saveDailyNotes(_body: string): Promise<string> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // No filesystem in the demo — clears nothing, returns null (SPEC §6.4).
  endOfDay(): Promise<ExportSummary | null> {
    return Promise.resolve(null);
  }
  // No EOD snapshot kept in the demo — nothing to undo.
  undoEndOfDay(): Promise<boolean> {
    return Promise.resolve(false);
  }
  // Working-day session (PLAN-WORKDAY) — spec'd out with the rest of the demo.
  startDay(): Promise<string | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  getSessionState(): Promise<SessionState> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  dailyLogExists(): Promise<boolean> {
    return Promise.resolve(false);
  }
  // No external mutations in the demo, so nothing to notify.
  subscribe(_onChange: () => void): () => void {
    return () => {};
  }
  // No global hotkey in the browser demo — nothing to subscribe to.
  onFocusCapture(_onCapture: () => void): () => void {
    return () => {};
  }
}
