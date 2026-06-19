// The storage seam (SPEC#storage). One interface, swappable implementations chosen
// at build time (memory now; `ipc` / `local` later). The renderer talks ONLY to
// this — never to fetch / localStorage / ipcRenderer directly (SPEC#storage).

import type {
  ActivityLogEntry,
  LogEntry,
  MeetingItem,
  NewMeetingItem,
  NewTaskItem,
  SystemLogEntry,
  TaskItem,
  WikiPage,
} from "../domain/types";

export type {
  ActivityLogEntry,
  LogEntry,
  MeetingItem,
  NewMeetingItem,
  NewTaskItem,
  SystemLogEntry,
  TaskItem,
  WikiPage,
};

export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<TaskItem[]>;
  get(id: string): Promise<TaskItem | null>;

  // Writes — each write also appends the appropriate curated `SystemLogEntry`(s)
  // to `logs[]` via the shared domain `curatedSystemEntries`, so behavior matches
  // across every mode.
  create(input: NewTaskItem): Promise<TaskItem>;
  update(id: string, patch: Partial<TaskItem>): Promise<TaskItem>;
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

  // Meetings (right-pane Meetings list). Day-scoped like `logs`: the EOD pipeline
  // mirrors each to a `meeting/YYYYMM/` file and clears the list. `addMeetings`
  // appends new meetings from the registration popover's titles (existing rows
  // untouched); `updateMeeting` edits a meeting's `title` / `done` / `notes`
  // / `tags` / `comments`; `removeMeeting` deletes one. Returns the full list
  // from `addMeetings` so the renderer can reconcile its state.
  listMeetings(): Promise<MeetingItem[]>;
  getMeeting(id: string): Promise<MeetingItem | null>;
  addMeetings(titles: string[]): Promise<MeetingItem[]>;
  updateMeeting(id: string, patch: Partial<MeetingItem>): Promise<MeetingItem>;
  removeMeeting(id: string): Promise<void>;
  // Reorder meetings to match `orderedIds` (mirrors `reorder` for tasks — a full
  // rewrite per drop is fine for a single user). Meetings are flat, so there is
  // no child-adjacency to preserve.
  reorderMeetings(orderedIds: string[]): Promise<void>;

  // Daily notes — one day-scoped, free-form Markdown document
  // edited as a whole (distinct from the append-only `logs` stream). Day-scoped
  // like `logs` / `meetings`: the EOD pipeline exports it into the daily file and
  // clears it. Renderer-driven autosave (no `store-changed` broadcast).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>;

  // Cross-cutting tag search (SPEC#tags): given a tag name (without `#`), collect
  // everything carrying it across the app — clicking a `#foo` token anywhere
  // routes here. Matching is case-insensitive. For tasks / wiki / meetings the
  // structured `tags[]` is matched; activity-log notes have no structured field,
  // so their inline `#foo` body tokens are matched instead. Scope is the current
  // working set: active items, all wiki pages (a `wiki/**/*.md` scan), and the
  // day-scoped meetings + log notes — archived items and past EOD exports are NOT
  // searched (a documented first-cut limitation).
  searchTag(tag: string): Promise<TagSearchResult>;

  // Every distinct tag in the current working set with its count (SPEC#tags) —
  // backs the Tags index (the Rail's fourth mode). Aggregated over the same
  // sources as `searchTag` (active items, all wiki pages, the day's meetings +
  // log notes), counting each entity once per tag. Tags are merged
  // case-insensitively (the count sums "Foo" + "foo"); the display keeps the
  // first-seen casing.
  listTags(): Promise<TagCount[]>;
}

// One row of the Tags index (SPEC#tags): a tag and how many things carry it.
export interface TagCount {
  tag: string;
  count: number;
}

// The result of a cross-cutting tag search (SPEC#tags), grouped by kind so the
// renderer can render labelled sections, each row linking to its own page. Wiki
// hits are the lightweight `WikiRef` (name + mtime); the rest carry the full
// record the list rows need.
export interface TagSearchResult {
  items: TaskItem[]; // active items whose `tags[]` includes the tag
  wiki: WikiRef[]; // wiki pages whose `tags:` frontmatter includes the tag
  meetings: MeetingItem[]; // day-scoped meetings whose `tags[]` includes the tag
  notes: ActivityLogEntry[]; // day-scoped log notes whose body mentions `#tag`
}

// A lightweight reference to an archived item, read from `todo/archived.md`
// Archived items leave the working-set JSON, so the
// Archived view (SPEC#persistence) lists these index rows instead of full `TaskItem`s; the full
// content is fetched on demand from the per-item file (`getArchived`). Frozen
// `status` / `size` / `tags` are intentionally NOT carried here (memo §3
// decision 1) — they are retired meta, openable in the file but not listed.
export interface ArchivedRef {
  id: string;
  title: string;
  archivedAt: string; // ISO
  path: string; // vault-relative path to the per-item Markdown file
}

// A lightweight reference to a standalone Wiki page, for the Wiki index view
// (SPEC#wiki). Produced by a cheap recursive scan of `wiki/**/*.md` — only the
// page `name` (derived from the file path, so it round-trips back to the file
// via `vault.wikiPath`) and `updatedAt` (file mtime); the body is NOT read. The
// full page is fetched on demand via `getWiki(name)` when one is opened.
export interface WikiRef {
  name: string;
  updatedAt: string; // ISO (file mtime)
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
}

// One declared argument of a slash command, parsed from its `@todaily.arg`
// metadata comments (SPEC#commands). `name` labels the input, `type` is the
// input kind (only "text" for the first cut), `placeholder` is an optional hint
// shown in the field. Order in `SlashCommand.args` is the argv order.
export interface SlashCommandArg {
  name: string;
  type: string;
  placeholder: string | null;
}

// A runnable slash command discovered in the commands directory (SPEC#commands).
// `name` is the command identifier shown/typed in the palette (its
// `@todaily.title`, defaulting to the path relative to the commands directory
// with the extension dropped — so `foo/bar.sh` defaults to `foo/bar`);
// `description` is the optional one-line `@todaily.description`; `args` are the
// declared positional inputs (empty = free-form / none). The on-disk path stays
// in the main process — the renderer runs a command by `name`.
export interface SlashCommand {
  name: string;
  description: string | null;
  args: SlashCommandArg[];
}

// The structured result of running a slash command (SPEC#commands). On success
// `output` is the JSON value parsed from the script's stdout (the renderer
// validates it into actions via `domain/commandActions`); `null` when the script
// printed nothing. On failure (non-zero exit, timeout, unreadable directory, or
// invalid JSON) `ok` is false and `error` carries a human-readable reason.
// `stderr` is whatever the script wrote to stderr (trimmed/capped), regardless
// of exit code, so the renderer can fold it into the run's system-log entry.
export interface CommandRunResult {
  ok: boolean;
  output: unknown;
  error: string | null;
  stderr: string | null;
}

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
  meetingCount: number; // per-meeting Markdown files written (the day's meetings)
  // Minutes worked this session (now − sessionStartedAt), for the post-EOD
  // greeting. `null` for a session-less (zero-activity) EOD or a
  // mode that doesn't track a session.
  workedMinutes: number | null;
  // Feel-good "what you got done today" stats for the post-EOD greeting, counted
  // from the working day (the session's start day) before the streams are cleared.
  doneTaskCount: number; // tasks whose `completedAt` falls on the working day
  doneMeetingCount: number; // meetings whose `completedAt` falls on the working day
  createdWikiTitles: string[]; // titles of wiki pages created today (from the day's `wiki.created` log)
  // The task completed today that had been open the longest (max
  // `completedAt − createdAt`), with that span in whole days. `null` when nothing
  // was completed today.
  longestDone: { title: string; days: number } | null;
}

// The working-day session: the renderer reads this to drive
// the empty-state greeting (morning vs. just-after-EOD) and the `Start day`
// affordance. Distinct from the day-scoped streams — it persists `startedAt` in
// the blob, while `canUndoEndOfDay` / `lastSessionDay` are session-only (main).
export interface SessionState {
  startedAt: string | null; // ISO; null = no session yet
  canUndoEndOfDay: boolean; // an EOD this session can still be undone
  lastSessionDay: string | null; // YYYY-MM-DD finalized by the last EOD (session-only)
}

// What `App.tsx` actually talks to: the storage interface (above) plus the two
// main-initiated toolbar actions (SPEC#layout / SPEC#non-goals) and a change subscription, so
// the renderer never reaches for `window.todaily` directly (SPEC#storage).
export interface TodoClient extends TodoStore {
  // Single end-of-day pipeline (SPEC#timeline / SPEC#timeline / SPEC#layout): mirror today's items
  // to per-item files, export the day's unified `logs` (notes + curated system
  // lines) to a daily Markdown file, archive done items into the file tree, then
  // clear the day's `logs` and `meetings`. Main-initiated (touches the filesystem); resolves to
  // `null` in modes with no vault (the day's streams are still cleared). The
  // standalone Archive-done action folded in here.
  endOfDay(): Promise<ExportSummary | null>;

  // Undo the most recent end-of-day (SPEC#timeline): restore the day's streams
  // (logs / meetings / notes) from a session-only, in-memory snapshot taken just
  // before EOD cleared them. Main-initiated (re-syncs via store-changed).
  // Resolves to `false` when there is nothing to undo (e.g. no EOD yet, an empty
  // day, or a mode without a snapshot). Does NOT un-archive items or delete the
  // daily/meeting files EOD wrote (by design).
  undoEndOfDay(): Promise<boolean>;

  // Archived items live in the Markdown file tree, not in `items` (SPEC#persistence).
  // `archivedRefs` lists the `archived.md` index;
  // `getArchived` reads one full item from its file (read-only DetailPage);
  // `restore` removes its index row, reads it back, and pushes it into the active
  // board. In modes without a vault: `[]`, `null`, and a reject respectively.
  archivedRefs(): Promise<ArchivedRef[]>;
  getArchived(id: string): Promise<TaskItem | null>;
  restore(id: string): Promise<TaskItem>;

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
  // metadata; `runCommand` executes one by `name` with the given positional
  // `args`, capturing its stdout JSON as a `CommandRunResult`. In modes without a
  // filesystem `listCommands` resolves to `[]` and `runCommand` returns a failure.
  listCommands(): Promise<SlashCommand[]>;
  runCommand(name: string, args: string[]): Promise<CommandRunResult>;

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
  // renderer-driven (no `store-changed` broadcast), like the meeting/notes reads;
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
}
