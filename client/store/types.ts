// The storage seam (SPEC#storage). One interface, swappable implementations chosen
// at build time (memory now; `ipc` / `local` later). The renderer talks ONLY to
// this — never to fetch / localStorage / ipcRenderer directly (SPEC#storage).

import type {
  ActivityLogEntry,
  DailyTask,
  LogEntry,
  NewTodoItem,
  SessionState,
  SystemLogEntry,
  TagCount,
  TagSearchResult,
  TodoItem,
  WikiPage,
  WikiRef,
} from "../domain/types";
import type { SplitGranularity } from "../lib/splitGranularity";
import type { ThemeId } from "../lib/themes";

export type {
  ActivityLogEntry,
  DailyTask,
  LogEntry,
  NewTodoItem,
  // Store-shared value types now live in client/domain/types.ts (so the shared
  // mutation core can use them without depending on client/store). Re-exported
  // here so existing `client/store/types` import paths keep working.
  SessionState,
  SystemLogEntry,
  TagCount,
  TagSearchResult,
  TodoItem,
  WikiPage,
  WikiRef,
};

export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<TodoItem[]>;
  get(id: string): Promise<TodoItem | null>;

  // Writes — each write also appends the appropriate curated `SystemLogEntry`(s)
  // to `logs[]` via the shared domain `curatedSystemEntries`, so behavior matches
  // across every mode.
  create(input: NewTodoItem): Promise<TodoItem>;
  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem>;
  remove(id: string): Promise<void>;

  // Reorder top-level siblings; pass the full top-level id order (SPEC#layout —
  // a full rewrite per drop is fine for a single user).
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (SPEC#timeline / SPEC#timeline). One unified `logs[]` stream holds both
  // user notes (`ActivityLogEntry`) and curated system lines (`SystemLogEntry`,
  // appended by the writes above); `appendLog`/`editLog`/`removeLog` only touch
  // user entries (system lines are immutable).
  //
  // The time-ordered, day-scoped view of the unified log (built via the shared
  // `buildTimeline`, so every mode agrees).
  timeline(): Promise<LogEntry[]>;
  // Append a user note; the store mints the id / `createdAt`.
  appendLog(body: string): Promise<LogEntry>;
  // Append a standalone `command.run` system line to the day-scoped Timeline
  // (SPEC#commands) — the immutable record of a slash command's outcome. The
  // message is pre-rendered by the caller (success/failure + any stderr).
  logCommandRun(message: string): Promise<void>;
  editLog(id: string, body: string): Promise<LogEntry>;
  // Physical delete for the first cut (SPEC#non-goals).
  removeLog(id: string): Promise<void>;
  // Set the "favorite" mark on a user note / reply (SPEC#timeline). Display-only;
  // surfaces as a ⭐ prefix in the daily-log export. System lines are immutable.
  setLogImportant(id: string, important: boolean): Promise<LogEntry>;
  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry>;

  // One-level thread replies on a user note (SPEC#timeline). Replies hang only off
  // user entries (system lines are immutable); each call returns the updated
  // parent entry so the renderer can re-render the thread. The store mints the
  // reply's id / `createdAt`.
  appendLogReply(parentId: string, body: string): Promise<LogEntry>;
  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry>;
  removeLogReply(parentId: string, replyId: string): Promise<void>;

  // DailyTasks (right-pane Daily tasks list). Day-scoped like `logs`: the EOD pipeline
  // inlines each into that day's daily log and clears the list. `addDailyTasks`
  // appends new daily tasks from the registration popover's titles (existing rows
  // untouched); `updateDailyTask` edits a daily task's `title` / `done` / `notes`
  // / `tags` / `comments`; `removeDailyTask` deletes one. Returns the full list
  // from `addDailyTasks` so the renderer can reconcile its state.
  listDailyTasks(): Promise<DailyTask[]>;
  getDailyTask(id: string): Promise<DailyTask | null>;
  addDailyTasks(titles: string[]): Promise<DailyTask[]>;
  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask>;
  removeDailyTask(id: string): Promise<void>;
  // Promote a daily task into a Todo item (SPEC#daily-tasks): mints a new item
  // from the task's title / notes / tags / starred (landing in inbox / today,
  // carrying its human comments) and removes the source daily task. Returns the
  // new item so the renderer can open it. One-way — there is no demotion.
  promoteDailyTask(id: string): Promise<TodoItem>;
  // Reorder dailyTasks to match `orderedIds` (mirrors `reorder` for tasks — a full
  // rewrite per drop is fine for a single user). DailyTasks are flat, so there is
  // no child-adjacency to preserve.
  reorderDailyTasks(orderedIds: string[]): Promise<void>;

  // Daily notes — one day-scoped, free-form Markdown document
  // edited as a whole (distinct from the append-only `logs` stream). Day-scoped
  // like `logs` / `dailyTasks`: the EOD pipeline exports it into the daily file and
  // clears it. Renderer-driven autosave (no `store-changed` broadcast).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>;

  // Cross-cutting tag search (SPEC#tags): given a tag name (without `#`), collect
  // everything carrying it across the app — clicking a `#foo` token anywhere
  // routes here. Matching is case-insensitive. For tasks / wiki / dailyTasks the
  // structured `tags[]` is matched; activity-log notes have no structured field,
  // so their inline `#foo` body tokens are matched instead. Scope is the current
  // working set: active items, all wiki pages (a `wiki/**/*.md` scan), and the
  // day-scoped dailyTasks + log notes — archived items and past EOD exports are NOT
  // searched (a documented first-cut limitation).
  searchTag(tag: string): Promise<TagSearchResult>;

  // Every distinct tag in the current working set with its count (SPEC#tags) —
  // backs the Tags index (the Rail's fourth mode). Aggregated over the same
  // sources as `searchTag` (active items, all wiki pages, the day's daily tasks +
  // log notes), counting each entity once per tag. Tags are merged
  // case-insensitively (the count sums "Foo" + "foo"); the display keeps the
  // first-seen casing.
  listTags(): Promise<TagCount[]>;
}

// A lightweight reference to an archived item, read from `todo/archived.md`
// Archived items leave the working-set JSON, so the
// Archived view (SPEC#persistence) lists these index rows instead of full `TodoItem`s; the full
// content is fetched on demand from the per-item file (`getArchived`). Frozen
// `status` / `size` / `tags` are intentionally NOT carried here (memo §3
// decision 1) — they are retired meta, openable in the file but not listed.
export interface ArchivedRef {
  id: string;
  title: string;
  archivedAt: string; // ISO
  path: string; // vault-relative path to the per-item Markdown file
}

// One selectable Enter-family key combo for the composer / reply send & newline
// assignments (settings, SPEC#timeline). `enter` = plain Enter, `shift` =
// Shift+Enter, `cmd` = Command/Meta+Enter, `option` = Option/Alt+Enter, `ctrl` =
// Control+Enter. Runtime helpers (label / event matching / resolution) live in
// `client/lib/composerKeys.ts`; the type sits here so the main process can read
// `AppSettings` without pulling a DOM-touching module.
export type ComposerKey = "enter" | "shift" | "cmd" | "option" | "ctrl";

// Each action (send / newline) accepts a SET of keys: any of `send` sends, any
// other Enter combo inserts a newline. `send` always holds at least one key.
export interface ComposerKeyPair {
  send: ComposerKey[];
  newline: ComposerKey[];
}

// User settings persisted outside the data blob.
// `vaultRoot` is the Markdown file tree's root directory. Changing it does NOT
// move existing files and takes effect on the next launch (documented first-cut
// limitation). `null` in modes without a filesystem (memory / `local`).
//
// Send/newline keys (`sendKeys` / `newlineKeys`) are each a SET of `ComposerKey`,
// chosen independently in settings; a key appearing in both surfaces a warning
// (send wins). Absent → derived from the legacy boolean `enterToSend` (`true`,
// the default = Enter sends / Shift+Enter newline; `false` = the inverse), kept
// only as that fallback. These apply immediately (renderer UI preferences, just
// persisted alongside the rest).
//
// The inline ReplyComposer (comment threads + Timeline note threads) has its own
// pair (`replySendKeys` / `replyNewlineKeys`): both `null` / absent = "match the
// composer" (the default), otherwise an explicit reply-only pair. Resolution
// lives in App + `client/lib/composerKeys.ts`.
export interface AppSettings {
  vaultRoot: string | null;
  enterToSend?: boolean;
  sendKeys?: ComposerKey[];
  newlineKeys?: ComposerKey[];
  replySendKeys?: ComposerKey[] | null;
  replyNewlineKeys?: ComposerKey[] | null;
  // Show the context hint bar: a one-line footer of the
  // focused pane's pressable keys. Optional so older settings files / the
  // filesystem-less stores fall back to the on-by-default behavior (`?? true`).
  hintBar?: boolean;
  // Enable browser spellcheck on the editor + all text inputs. Optional so older
  // settings files / the filesystem-less stores fall back to off (`?? false`),
  // preserving the long-standing no-spellcheck behavior.
  spellCheck?: boolean;
  // Last main-window bounds + maximized state, persisted by the Electron main
  // process so the window reopens where the user left it. Absent on first run →
  // a default size clamped to the screen's work area (so it never opens larger
  // than a small display). `x`/`y` absent → let the OS center the window.
  windowBounds?: { x?: number; y?: number; width: number; height: number };
  windowMaximized?: boolean;
  // Directory of user-provided executable "slash command" scripts (SPEC#commands).
  // `null` / absent = the feature is off (the Command palette shows a hint to
  // configure it). Picked via a folder picker in Settings, like `vaultRoot`.
  // Has no effect in modes without a filesystem (memory / `local`).
  commandsDir?: string | null;
  // Accent color theme id (see `client/lib/themes.ts`). Applied to <html> as a
  // `data-theme` attribute at runtime. Optional so older settings files / the
  // filesystem-less stores fall back to the default theme (`resolveTheme`).
  theme?: ThemeId;
  // Date-folder granularity for the Markdown file tree, chosen independently for
  // `todo/` and `daily/` (see `client/lib/splitGranularity.ts`). Like `vaultRoot`,
  // a change does NOT move existing files and takes effect on the next launch (the
  // Vault is bound once at boot). Optional so older settings files / the
  // filesystem-less stores fall back to the default `month` layout (`resolveSplit`).
  todoSplit?: SplitGranularity;
  dailySplit?: SplitGranularity;
}

// One declared argument of a slash command, parsed from its `@todaily.arg`
// metadata comments (SPEC#commands). `name` labels the input, `type` is the
// input kind — a literal union with only "text" for the first cut, so adding a
// kind forces every consumer to handle it. `placeholder` is an optional hint
// shown in the field. Order in `SlashCommand.args` is the argv order.
export interface SlashCommandArg {
  name: string;
  type: "text";
  placeholder: string | null;
}

// A runnable slash command discovered in the commands directory (SPEC#commands).
// `id` is the stable identifier the renderer runs a command by: the path
// relative to the commands directory with the extension dropped and separators
// normalised to `/` (so `foo/bar.sh` is `foo/bar`) — unique per file, unlike
// the display name. `name` is the display name shown/typed in the palette (its
// `@todaily.title`, defaulting to `id`) — two files may declare the same title,
// so it must not be used for resolution. `description` is the optional one-line
// `@todaily.description`; `args` are the declared positional inputs (empty =
// free-form / none). The on-disk path stays in the main process.
export interface SlashCommand {
  id: string;
  name: string;
  description: string | null;
  args: SlashCommandArg[];
}

// The structured result of running a slash command (SPEC#commands), a
// discriminated union on `ok`. On success `output` is the JSON value parsed
// from the script's stdout (the renderer validates it into actions via
// `domain/commandActions`); `null` when the script printed nothing. On failure
// (non-zero exit, timeout, unreadable directory, or invalid JSON) `error`
// carries a human-readable reason. `stderr` is whatever the script wrote to
// stderr (trimmed/capped), regardless of exit code, so the renderer can fold it
// into the run's system-log entry.
export type CommandRunResult =
  | { ok: true; output: unknown; stderr: string | null }
  | { ok: false; error: string; stderr: string | null };

// Summary returned by the end-of-day daily-log export (SPEC#timeline / SPEC#timeline).
// `null` from `TodoClient.endOfDay` means "no filesystem in this mode" (the
// `local` demo and the in-memory store have nowhere to write the daily file).
export interface ExportSummary {
  dir: string;
  itemCount: number; // timeline entries written to the daily-log file
  fileCount: number; // daily-log files written (always 1)
  // End-of-day also mirrors per-item files and archives done items;
  // these count that work for the toast.
  archivedCount: number; // done items moved to the archived index
  itemFileCount: number; // per-item Markdown files written / refreshed
  dailyTaskCount: number; // daily tasks with notes/comments inlined into the daily log
  // Minutes worked this session (now − sessionStartedAt), for the post-EOD
  // greeting. `null` for a session-less (zero-activity) EOD or a
  // mode that doesn't track a session.
  workedMinutes: number | null;
  // Feel-good "what you got done today" stats for the post-EOD greeting, counted
  // from the working day (the session's start day) before the streams are cleared.
  doneTaskCount: number; // tasks whose `completedAt` falls on the working day
  doneDailyTaskCount: number; // dailyTasks whose `completedAt` falls on the working day
  createdWikiTitles: string[]; // titles of wiki pages created today (from the day's `wiki.created` log)
  // The task completed today that had been open the longest (max
  // `completedAt − createdAt`), with that span in whole days. `null` when nothing
  // was completed today.
  longestDone: { title: string; days: number } | null;
}

// Browser-style back / forward availability, pushed from the Electron main
// process (SPEC#layout). The webContents session history is the source of truth —
// it natively knows whether a forward entry exists and survives a renderer
// reload, which an in-renderer index can't. `{ false, false }` outside Electron
// (no main to push).
export interface HistoryState {
  canGoBack: boolean;
  canGoForward: boolean;
}

// What `App.tsx` actually talks to: the storage interface (above) plus the two
// main-initiated toolbar actions (SPEC#layout / SPEC#non-goals) and a change subscription, so
// the renderer never reaches for `window.todaily` directly (SPEC#storage).
export interface TodoClient extends TodoStore {
  // Single end-of-day pipeline (SPEC#timeline / SPEC#timeline / SPEC#layout): mirror today's items
  // to per-item files, export the day's unified `logs` (notes + curated system
  // lines) to a daily Markdown file, archive done items into the file tree, then
  // clear the day's `logs` and `dailyTasks`. Main-initiated (touches the filesystem); resolves to
  // `null` in modes with no vault (the day's streams are still cleared). The
  // standalone Archive-done action folded in here.
  endOfDay(): Promise<ExportSummary | null>;

  // Undo the most recent end-of-day (SPEC#timeline): restore the day's streams
  // (logs / dailyTasks / notes) from a session-only, in-memory snapshot taken just
  // before EOD cleared them. Main-initiated (re-syncs via store-changed).
  // Resolves to `false` when there is nothing to undo (e.g. no EOD yet, an empty
  // day, or a mode without a snapshot). Does NOT un-archive items or delete the
  // daily/dailyTask files EOD wrote (by design).
  undoEndOfDay(): Promise<boolean>;

  // Archived items live in the Markdown file tree, not in `items` (SPEC#persistence).
  // `archivedRefs` lists the `archived.md` index;
  // `getArchived` reads one full item from its file (read-only DetailPage);
  // `restore` removes its index row, reads it back, and pushes it into the active
  // board. In modes without a vault: `[]`, `null`, and a reject respectively.
  archivedRefs(): Promise<ArchivedRef[]>;
  getArchived(id: string): Promise<TodoItem | null>;
  restore(id: string): Promise<TodoItem>;

  // Whether this mode is backed by a real filesystem (the Electron `ipc` store
  // and the Node-server `http` store). Gates the Vault / Commands folder settings
  // and the vault-backed Wiki / Archived features, all no-ops in the
  // filesystem-less `memory` / `local` modes.
  readonly hasFileSystem: boolean;

  // Whether the Vault / Commands folders can be changed from the UI (an OS folder
  // picker). Only the Electron `ipc` store: the `http` store fixes them from
  // environment variables (read-only in Settings), and the filesystem-less
  // `memory` / `local` modes have no folders at all. Gates the "Change…" buttons.
  readonly pathsEditable: boolean;

  // Settings. `getSettings` reads the persisted
  // settings; `setVaultRoot` pops a folder picker (main) and persists the chosen
  // root, returning the updated settings. `updateSettings` persists a partial
  // patch of the renderer-owned fields (e.g. `enterToSend`) and returns the
  // merged settings. In modes without a filesystem these resolve to the
  // in-memory defaults.
  getSettings(): Promise<AppSettings>;
  setVaultRoot(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  // Pop a folder picker (main) and persist the chosen slash-commands directory,
  // returning the updated settings (SPEC#commands). Mirrors `setVaultRoot`; a
  // no-op returning the current settings in modes without a filesystem.
  setCommandsDir(): Promise<AppSettings>;

  // Slash commands (SPEC#commands): external executable scripts the user keeps in
  // `commandsDir`, surfaced in the ⌘K Command palette. `listCommands` scans the
  // directory (executable files only) and parses each one's `@todaily.*`
  // metadata; `runCommand` executes one by its path-derived `id` (NOT the
  // display name, which two files may share) with the given positional `args`,
  // capturing its stdout JSON as a `CommandRunResult`. In modes without a
  // filesystem `listCommands` resolves to `[]` and `runCommand` returns a failure.
  listCommands(): Promise<SlashCommand[]>;
  runCommand(id: string, args: string[]): Promise<CommandRunResult>;

  // Standalone Wiki pages (SPEC#wiki). Addressed by `name` (the `[[Name]]`
  // wikilink target) and backed by `wiki/<slug>.md` in the vault. `getWiki`
  // returns null for a page that doesn't exist yet (the renderer opens an empty
  // editor); `saveWiki` creates or overwrites the file (created on first save,
  // Obsidian-style). The renderer holds the authoritative `WikiPage` (body +
  // tags + comments) and sends the whole next page. In modes without a
  // filesystem the in-memory store keeps them in memory; `local` resolves to
  // null / a transient page.
  getWiki(name: string): Promise<WikiPage | null>;
  saveWiki(page: WikiPage): Promise<WikiPage>;
  // List every wiki page (the Wiki index view, SPEC#wiki): a cheap recursive
  // `wiki/**/*.md` scan returning names + mtime only (no body read), left
  // unsorted/unfiltered for the renderer to order. In modes without a filesystem
  // the in-memory store still lists the pages it holds; `local` resolves to `[]`.
  listWiki(): Promise<WikiRef[]>;
  // Rename a page: move `wiki/<slug(from)>.md` to the slug of `page.name`,
  // writing `page` there. Rejects with `wiki-rename-conflict` if a different
  // page already occupies the target (no clobber). Wikilink references
  // elsewhere are left dangling (Obsidian-style; no vault-wide rewrite).
  renameWiki(from: string, page: WikiPage): Promise<WikiPage>;
  // Delete a page's file. No-op for a never-saved page / no filesystem.
  removeWiki(name: string): Promise<void>;

  // Working-day session. `startDay` explicitly opens the session
  // (the empty-state button; the first day-scoped mutation opens it implicitly),
  // returning the current `startedAt`. `getSessionState` is the renderer's read
  // for the empty-state greeting. `dailyLogExists` reports whether today's daily
  // file is already written, so `Start day` can warn before overwriting it. All
  // renderer-driven (no `store-changed` broadcast), like the dailyTask/notes reads;
  // in modes without a filesystem `dailyLogExists` resolves to `false`.
  startDay(): Promise<string | null>;
  getSessionState(): Promise<SessionState>;
  dailyLogExists(): Promise<boolean>;

  // Subscribe to main-initiated mutations (end-of-day, future import): the
  // callback fires after main pushes `todaily:store-changed` (SPEC#storage). Returns
  // an unsubscribe fn. A no-op (returns a noop unsubscribe) where main can't push.
  subscribe(onChange: () => void): () => void;

  // Subscribe to the global quick-capture hotkey (SPEC#storage `todaily:focus-capture`):
  // the callback fires when main brings the window forward, so the renderer can
  // focus its quick-capture input. Returns an unsubscribe fn. A no-op where there
  // is no global hotkey (the in-memory store, the `local` demo).
  onFocusCapture(onCapture: () => void): () => void;

  // Subscribe to a main-initiated request to open the settings overlay (the
  // macOS app-menu "Settings…" item, SPEC#storage `todaily:open-settings`).
  // Returns an unsubscribe fn. A no-op where there is no app menu (the
  // in-memory store, the `local` demo, the HTTP target).
  onOpenSettings(onOpen: () => void): () => void;

  // Subscribe to the back / forward availability pushed by main on every
  // navigation (SPEC#layout `todaily:history-state`), driving the ‹ / › chevrons.
  // Returns an unsubscribe fn. A no-op where there is no main process (the
  // in-memory store, the `local` demo, the HTTP target) — the flags stay
  // `{ false, false }` there.
  onHistoryState(onState: (state: HistoryState) => void): () => void;
}
