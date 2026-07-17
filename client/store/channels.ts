// Method name → `todaily:*` channel name (SPEC#storage) — the single source of
// truth for the invoke plumbing. Three surfaces are generated from this map so
// they can never drift: the preload bridge (electron/preload/index.ts), the
// renderer's HttpStore (client/store/httpStore.ts), and the shared dispatch
// table (backend/dispatch.ts) both transports iterate. Adding a verb is one row
// here plus the service method (plus a dispatch override only when the handler
// has real logic).
//
// Pure TS with no electron / DOM / Node imports, like the rest of client/store's
// contract types — the preload and the Node-server build both bundle it.

import type { TodailyBridge } from "./ipcBridge";

// The main → renderer subscriptions ride `send` channels, not invoke — the
// preload hand-wires those four (see electron/preload/index.ts).
export type SubscriptionMethod =
  | "onFocusCapture"
  | "onOpenSettings"
  | "onStoreChanged"
  | "onHistoryState";

// Every request/response method crossing the bridge. `satisfies` below forces
// the map to cover exactly this set — a new TodoClient method is a type error
// here until it gets a channel.
export type InvokeMethod = Exclude<keyof TodailyBridge, SubscriptionMethod>;

export const CHANNELS = {
  // Reads + writes.
  list: "todaily:list",
  get: "todaily:get",
  create: "todaily:create",
  update: "todaily:update",
  remove: "todaily:remove",
  reorder: "todaily:reorder",

  // Activity log (SPEC#timeline).
  timeline: "todaily:timeline",
  appendLog: "todaily:log-append",
  logCommandRun: "todaily:log-command-run",
  editLog: "todaily:log-edit",
  removeLog: "todaily:log-remove",
  setLogImportant: "todaily:log-set-important",
  setLogReplyImportant: "todaily:log-reply-set-important",
  appendLogReply: "todaily:log-reply-append",
  editLogReply: "todaily:log-reply-edit",
  removeLogReply: "todaily:log-reply-remove",

  // End-of-day pipeline (SPEC#timeline).
  endOfDay: "todaily:end-of-day",
  undoEndOfDay: "todaily:undo-end-of-day",

  // DailyTasks (right-pane Daily tasks list).
  listDailyTasks: "todaily:daily-tasks-list",
  getDailyTask: "todaily:daily-task-get",
  addDailyTasks: "todaily:daily-tasks-add",
  updateDailyTask: "todaily:daily-task-update",
  removeDailyTask: "todaily:daily-task-remove",
  promoteDailyTask: "todaily:daily-task-promote",
  reorderDailyTasks: "todaily:daily-tasks-reorder",

  // Daily notes (SPEC#timeline).
  getDailyNotes: "todaily:daily-notes-get",
  saveDailyNotes: "todaily:daily-notes-save",

  // Archived items, sourced from the Markdown file tree.
  archivedRefs: "todaily:archived-refs",
  getArchived: "todaily:get-archived",
  restore: "todaily:restore",

  // Settings.
  getSettings: "todaily:get-settings",
  setVaultRoot: "todaily:set-vault-root",
  updateSettings: "todaily:update-settings",
  setCommandsDir: "todaily:set-commands-dir",

  // Slash commands (SPEC#commands).
  listCommands: "todaily:commands-list",
  runCommand: "todaily:command-run",

  // Standalone Wiki pages (SPEC#wiki) + tags (SPEC#tags).
  getWiki: "todaily:wiki-get",
  saveWiki: "todaily:wiki-save",
  listWiki: "todaily:wiki-list",
  renameWiki: "todaily:wiki-rename",
  removeWiki: "todaily:wiki-remove",
  searchTag: "todaily:search-tag",
  listTags: "todaily:list-tags",

  // Working-day session.
  startDay: "todaily:start-day",
  getSessionState: "todaily:session-state",
  dailyLogExists: "todaily:daily-exists",
} as const satisfies Record<InvokeMethod, `todaily:${string}`>;

// The transport-specific folder pickers (SPEC#storage): Electron pops a native
// dialog, the HTTP server treats the env-fixed paths as read-only. Excluded from
// the shared dispatch table — each transport handles these two itself.
export const PATH_SETTER_METHODS = ["setVaultRoot", "setCommandsDir"] as const;

export type PathSetterMethod = (typeof PATH_SETTER_METHODS)[number];

export const PATH_SETTER_CHANNELS: readonly string[] = PATH_SETTER_METHODS.map(
  (method) => CHANNELS[method],
);
