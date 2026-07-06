// Preload bridge (SPEC#storage).
//
// contextIsolation + sandbox are on (electron/main/index.ts), so this is the only
// place a renderer-reachable surface can be exposed. It exposes exactly the typed
// `window.todaily` API and nothing else — every channel name is hard-coded here
// (a whitelist), and raw `ipcRenderer` is never handed to the renderer (security
// baseline, SPEC#persistence). The shape is checked against the shared `TodaiilyBridge`
// contract so the preload and the renderer's IpcStore can't drift.

import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron";
import type {
  DailyTask,
  NewTodoItem,
  TodoItem,
  WikiPage,
} from "../../client/domain/types";
import type { TodaiilyBridge } from "../../client/store/ipcBridge";
import type { AppSettings } from "../../client/store/types";

// Subscribe to a main→renderer `send` channel, returning an unsubscribe fn so
// React effects clean up without leaking listeners. The event payload is dropped
// — these are bare "something changed" pings (SPEC#storage).
function subscribe(channel: string, cb: () => void): () => void {
  const listener = (_e: IpcRendererEvent) => cb();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Like `subscribe`, but forwards the event's payload — for pings that carry data
// (e.g. the history back/forward state, SPEC#layout).
function subscribeWith<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const bridge: TodaiilyBridge = {
  list: () => ipcRenderer.invoke("todaily:list"),
  get: (id: string) => ipcRenderer.invoke("todaily:get", id),
  create: (input: NewTodoItem) => ipcRenderer.invoke("todaily:create", input),
  update: (id: string, patch: Partial<TodoItem>) =>
    ipcRenderer.invoke("todaily:update", id, patch),
  remove: (id: string) => ipcRenderer.invoke("todaily:remove", id),
  reorder: (orderedIds: string[]) =>
    ipcRenderer.invoke("todaily:reorder", orderedIds),
  // Activity log (SPEC#timeline / SPEC#timeline).
  timeline: () => ipcRenderer.invoke("todaily:timeline"),
  appendLog: (body: string) => ipcRenderer.invoke("todaily:log-append", body),
  logCommandRun: (message: string) =>
    ipcRenderer.invoke("todaily:log-command-run", message),
  editLog: (id: string, body: string) =>
    ipcRenderer.invoke("todaily:log-edit", id, body),
  removeLog: (id: string) => ipcRenderer.invoke("todaily:log-remove", id),
  setLogImportant: (id: string, important: boolean) =>
    ipcRenderer.invoke("todaily:log-set-important", id, important),
  setLogReplyImportant: (
    parentId: string,
    replyId: string,
    important: boolean,
  ) =>
    ipcRenderer.invoke(
      "todaily:log-reply-set-important",
      parentId,
      replyId,
      important,
    ),
  appendLogReply: (parentId: string, body: string) =>
    ipcRenderer.invoke("todaily:log-reply-append", parentId, body),
  editLogReply: (parentId: string, replyId: string, body: string) =>
    ipcRenderer.invoke("todaily:log-reply-edit", parentId, replyId, body),
  removeLogReply: (parentId: string, replyId: string) =>
    ipcRenderer.invoke("todaily:log-reply-remove", parentId, replyId),
  endOfDay: () => ipcRenderer.invoke("todaily:end-of-day"),
  undoEndOfDay: () => ipcRenderer.invoke("todaily:undo-end-of-day"),
  // DailyTasks (right-pane Daily tasks list).
  listDailyTasks: () => ipcRenderer.invoke("todaily:daily-tasks-list"),
  getDailyTask: (id: string) =>
    ipcRenderer.invoke("todaily:daily-task-get", id),
  addDailyTasks: (titles: string[]) =>
    ipcRenderer.invoke("todaily:daily-tasks-add", titles),
  updateDailyTask: (id: string, patch: Partial<DailyTask>) =>
    ipcRenderer.invoke("todaily:daily-task-update", id, patch),
  removeDailyTask: (id: string) =>
    ipcRenderer.invoke("todaily:daily-task-remove", id),
  promoteDailyTask: (id: string) =>
    ipcRenderer.invoke("todaily:daily-task-promote", id),
  reorderDailyTasks: (orderedIds: string[]) =>
    ipcRenderer.invoke("todaily:daily-tasks-reorder", orderedIds),
  // Daily notes (SPEC#timeline).
  getDailyNotes: () => ipcRenderer.invoke("todaily:daily-notes-get"),
  saveDailyNotes: (body: string) =>
    ipcRenderer.invoke("todaily:daily-notes-save", body),
  // Archived items + settings.
  archivedRefs: () => ipcRenderer.invoke("todaily:archived-refs"),
  getArchived: (id: string) => ipcRenderer.invoke("todaily:get-archived", id),
  restore: (id: string) => ipcRenderer.invoke("todaily:restore", id),
  getSettings: () => ipcRenderer.invoke("todaily:get-settings"),
  setVaultRoot: () => ipcRenderer.invoke("todaily:set-vault-root"),
  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke("todaily:update-settings", patch),
  setCommandsDir: () => ipcRenderer.invoke("todaily:set-commands-dir"),
  // Slash commands (SPEC#commands).
  listCommands: () => ipcRenderer.invoke("todaily:commands-list"),
  runCommand: (name: string, args: string[]) =>
    ipcRenderer.invoke("todaily:command-run", name, args),
  // Standalone Wiki pages (SPEC#wiki).
  getWiki: (name: string) => ipcRenderer.invoke("todaily:wiki-get", name),
  saveWiki: (page: WikiPage) => ipcRenderer.invoke("todaily:wiki-save", page),
  listWiki: () => ipcRenderer.invoke("todaily:wiki-list"),
  renameWiki: (from: string, page: WikiPage) =>
    ipcRenderer.invoke("todaily:wiki-rename", from, page),
  removeWiki: (name: string) => ipcRenderer.invoke("todaily:wiki-remove", name),
  // Cross-cutting tag search + index (SPEC#tags).
  searchTag: (tag: string) => ipcRenderer.invoke("todaily:search-tag", tag),
  listTags: () => ipcRenderer.invoke("todaily:list-tags"),
  // Working-day session.
  startDay: () => ipcRenderer.invoke("todaily:start-day"),
  getSessionState: () => ipcRenderer.invoke("todaily:session-state"),
  dailyLogExists: () => ipcRenderer.invoke("todaily:daily-exists"),
  onFocusCapture: (cb: () => void) => subscribe("todaily:focus-capture", cb),
  onOpenSettings: (cb: () => void) => subscribe("todaily:open-settings", cb),
  onStoreChanged: (cb: () => void) => subscribe("todaily:store-changed", cb),
  onHistoryState: (cb) => subscribeWith("todaily:history-state", cb),
};

contextBridge.exposeInMainWorld("todaily", bridge);

// Expose the OS platform so the renderer can adapt its chrome — e.g. drawing the
// custom unified titlebar only on macOS (where the native one is hidden).
contextBridge.exposeInMainWorld("todailyPlatform", process.platform);
