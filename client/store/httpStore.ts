// HttpStore — the renderer's TodoClient for `http` mode (the Node local server).
//
// Each method is a one-liner over `POST /api`: the same channel names the IPC
// bridge uses, sent as `{ channel, args }` to the Node server, which dispatches
// through the shared table (server/app.ts). The SPA is served same-origin by that
// server, so a relative `/api` works in both the built and the HMR-dev setups.
//
// No push channels: a single local instance only changes data through these
// calls (no server-pushed changes), so `subscribe` is fed
// locally — the main-initiated-looking actions (end-of-day / undo / restore)
// notify subscribers right after they resolve, and `onFocusCapture` is a no-op
// (no global hotkey in the browser).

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
  SessionState,
  SlashCommand,
  TagCount,
  TagSearchResult,
  TodoClient,
  WikiRef,
} from "./types";

// The server's response envelope. `ok: false` carries a human-readable reason,
// re-thrown here so callers see a normal rejected promise.
interface ApiResponse {
  ok: boolean;
  value?: unknown;
  error?: string;
}

// POST one channel call to the server and unwrap the result. Rejects on a
// transport error or an `ok: false` envelope.
async function call(channel: string, args: unknown[]): Promise<unknown> {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ channel, args }),
  });
  if (!res.ok) {
    throw new Error(`HttpStore: ${channel} failed (HTTP ${res.status})`);
  }
  const body = (await res.json()) as ApiResponse;
  if (!body.ok) {
    throw new Error(body.error ?? `HttpStore: ${channel} failed`);
  }
  return body.value;
}

export class HttpStore implements TodoClient {
  // The server has a vault (local fs), so the vault-backed features show.
  readonly hasFileSystem = true;
  // The Vault / Commands folders are fixed by environment variables on the
  // server, so they are read-only in Settings (no folder picker).
  readonly pathsEditable = false;

  // Local subscribers, notified after a main-initiated-looking mutation resolves
  // (the push-channel substitute, see the file header).
  private readonly subscribers = new Set<() => void>();
  private notifySubscribers(): void {
    for (const cb of this.subscribers) cb();
  }

  list(): Promise<TodoItem[]> {
    return call("todaily:list", []) as Promise<TodoItem[]>;
  }
  get(id: string): Promise<TodoItem | null> {
    return call("todaily:get", [id]) as Promise<TodoItem | null>;
  }
  create(input: NewTodoItem): Promise<TodoItem> {
    return call("todaily:create", [input]) as Promise<TodoItem>;
  }
  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem> {
    return call("todaily:update", [id, patch]) as Promise<TodoItem>;
  }
  remove(id: string): Promise<void> {
    return call("todaily:remove", [id]) as Promise<void>;
  }
  reorder(orderedIds: string[]): Promise<void> {
    return call("todaily:reorder", [orderedIds]) as Promise<void>;
  }
  // Activity log (SPEC#timeline).
  timeline(): Promise<LogEntry[]> {
    return call("todaily:timeline", []) as Promise<LogEntry[]>;
  }
  appendLog(body: string): Promise<LogEntry> {
    return call("todaily:log-append", [body]) as Promise<LogEntry>;
  }
  logCommandRun(message: string): Promise<void> {
    return call("todaily:log-command-run", [message]) as Promise<void>;
  }
  editLog(id: string, body: string): Promise<LogEntry> {
    return call("todaily:log-edit", [id, body]) as Promise<LogEntry>;
  }
  removeLog(id: string): Promise<void> {
    return call("todaily:log-remove", [id]) as Promise<void>;
  }
  setLogImportant(id: string, important: boolean): Promise<LogEntry> {
    return call("todaily:log-set-important", [
      id,
      important,
    ]) as Promise<LogEntry>;
  }
  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry> {
    return call("todaily:log-reply-set-important", [
      parentId,
      replyId,
      important,
    ]) as Promise<LogEntry>;
  }
  appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    return call("todaily:log-reply-append", [
      parentId,
      body,
    ]) as Promise<LogEntry>;
  }
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry> {
    return call("todaily:log-reply-edit", [
      parentId,
      replyId,
      body,
    ]) as Promise<LogEntry>;
  }
  removeLogReply(parentId: string, replyId: string): Promise<void> {
    return call("todaily:log-reply-remove", [
      parentId,
      replyId,
    ]) as Promise<void>;
  }
  // End-of-day pipeline — main-initiated-looking, so notify local subscribers
  // after it resolves (the push-channel substitute).
  async endOfDay(): Promise<ExportSummary | null> {
    const summary = (await call(
      "todaily:end-of-day",
      [],
    )) as ExportSummary | null;
    this.notifySubscribers();
    return summary;
  }
  async undoEndOfDay(): Promise<boolean> {
    const restored = (await call("todaily:undo-end-of-day", [])) as boolean;
    if (restored) this.notifySubscribers();
    return restored;
  }
  // DailyTasks (right-pane Daily tasks list).
  listDailyTasks(): Promise<DailyTask[]> {
    return call("todaily:daily-tasks-list", []) as Promise<DailyTask[]>;
  }
  getDailyTask(id: string): Promise<DailyTask | null> {
    return call("todaily:daily-task-get", [id]) as Promise<DailyTask | null>;
  }
  addDailyTasks(titles: string[]): Promise<DailyTask[]> {
    return call("todaily:daily-tasks-add", [titles]) as Promise<DailyTask[]>;
  }
  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask> {
    return call("todaily:daily-task-update", [id, patch]) as Promise<DailyTask>;
  }
  removeDailyTask(id: string): Promise<void> {
    return call("todaily:daily-task-remove", [id]) as Promise<void>;
  }
  promoteDailyTask(id: string): Promise<TodoItem> {
    return call("todaily:daily-task-promote", [id]) as Promise<TodoItem>;
  }
  reorderDailyTasks(orderedIds: string[]): Promise<void> {
    return call("todaily:daily-tasks-reorder", [orderedIds]) as Promise<void>;
  }
  // Daily notes (SPEC#timeline).
  getDailyNotes(): Promise<string> {
    return call("todaily:daily-notes-get", []) as Promise<string>;
  }
  saveDailyNotes(body: string): Promise<string> {
    return call("todaily:daily-notes-save", [body]) as Promise<string>;
  }
  // Archived items, sourced from the file tree. `restore` is main-initiated-
  // looking, so notify local subscribers after it resolves.
  archivedRefs(): Promise<ArchivedRef[]> {
    return call("todaily:archived-refs", []) as Promise<ArchivedRef[]>;
  }
  getArchived(id: string): Promise<TodoItem | null> {
    return call("todaily:get-archived", [id]) as Promise<TodoItem | null>;
  }
  async restore(id: string): Promise<TodoItem> {
    const restored = (await call("todaily:restore", [id])) as TodoItem;
    this.notifySubscribers();
    return restored;
  }
  // Settings. The path setters are read-only no-ops on the server (the folders
  // come from environment variables), returning the current settings.
  getSettings(): Promise<AppSettings> {
    return call("todaily:get-settings", []) as Promise<AppSettings>;
  }
  setVaultRoot(): Promise<AppSettings> {
    return call("todaily:set-vault-root", []) as Promise<AppSettings>;
  }
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return call("todaily:update-settings", [patch]) as Promise<AppSettings>;
  }
  setCommandsDir(): Promise<AppSettings> {
    return call("todaily:set-commands-dir", []) as Promise<AppSettings>;
  }
  // Slash commands (SPEC#commands).
  listCommands(): Promise<SlashCommand[]> {
    return call("todaily:commands-list", []) as Promise<SlashCommand[]>;
  }
  runCommand(name: string, args: string[]): Promise<CommandRunResult> {
    return call("todaily:command-run", [
      name,
      args,
    ]) as Promise<CommandRunResult>;
  }
  // Standalone Wiki pages (SPEC#wiki).
  getWiki(name: string): Promise<WikiPage | null> {
    return call("todaily:wiki-get", [name]) as Promise<WikiPage | null>;
  }
  saveWiki(page: WikiPage): Promise<WikiPage> {
    return call("todaily:wiki-save", [page]) as Promise<WikiPage>;
  }
  listWiki(): Promise<WikiRef[]> {
    return call("todaily:wiki-list", []) as Promise<WikiRef[]>;
  }
  renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    return call("todaily:wiki-rename", [from, page]) as Promise<WikiPage>;
  }
  removeWiki(name: string): Promise<void> {
    return call("todaily:wiki-remove", [name]) as Promise<void>;
  }
  searchTag(tag: string): Promise<TagSearchResult> {
    return call("todaily:search-tag", [tag]) as Promise<TagSearchResult>;
  }
  listTags(): Promise<TagCount[]> {
    return call("todaily:list-tags", []) as Promise<TagCount[]>;
  }
  // Working-day session.
  startDay(): Promise<string | null> {
    return call("todaily:start-day", []) as Promise<string | null>;
  }
  getSessionState(): Promise<SessionState> {
    return call("todaily:session-state", []) as Promise<SessionState>;
  }
  dailyLogExists(): Promise<boolean> {
    return call("todaily:daily-exists", []) as Promise<boolean>;
  }
  // Re-sync trigger. No server push (single local instance); the mutations above
  // notify these subscribers directly after they resolve.
  subscribe(onChange: () => void): () => void {
    this.subscribers.add(onChange);
    return () => this.subscribers.delete(onChange);
  }
  // No global quick-capture hotkey in the browser.
  onFocusCapture(): () => void {
    return () => {};
  }
  // No app menu in the browser.
  onOpenSettings(): () => void {
    return () => {};
  }
  // No Electron main process, so no navigation-history push — the flags stay
  // `{ false, false }` and the ‹ / › chevrons render disabled.
  onHistoryState(): () => void {
    return () => {};
  }
}
