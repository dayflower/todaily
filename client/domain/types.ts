// Core domain types for Todaily.
//
// This layer is pure TS — no React, no DOM, no Node — so both the renderer and
// the Electron main process can import it (shared-bundle discipline).
// Presentation helpers live in client/lib/visuals.ts, not here.

export type Status =
  | "inbox"
  | "ongoing"
  | "doing"
  | "waiting"
  | "done"
  | "dropped";
// `archived` is a terminal, mutually-exclusive horizon (an archived item has no
// active horizon). It is NOT part of HORIZON_ORDER below — the board tabs,
// kanban columns, and horizon pills only ever offer the three tabbed active
// horizons; archived items live in their own read-only view (see
// SPEC#status-and-horizon / SPEC#persistence). `cold` is an ordinary active
// horizon (archived at end of day, found by tag search, list/kanban — just like
// today/week/someday), but it is reached via its own icon button beside Archived
// rather than a tab, so it too is excluded from HORIZON_ORDER (see SPEC#layout).
export type Horizon = "today" | "week" | "someday" | "cold" | "archived";
// Any non-terminal horizon (everything except `archived`) — the set an item can
// be moved between. Includes `cold`. Distinct from HORIZON_ORDER, which is only
// the *tabbed* subset (cold is selectable but not a tab).
export type ActiveHorizon = Exclude<Horizon, "archived">;
// A T-shirt size value. Always a concrete size — "no size assigned" is
// expressed as `Size | null` at the usage site (e.g. `TodoItem.size`), not
// baked into the type.
export type Size = "XS" | "S" | "M" | "L" | "XL" | "XXL";
export type View = "list" | "kanban" | "horizon";

// The Main pane view, picked by the Rail's toggle group: `todo` shows the
// TODO board over the activity log,
// `notes` the day-scoped daily-notes document, `wiki` the standalone Wiki index
// (SPEC#wiki), `tags` the cross-cutting tag index (SPEC#tags). Renderer-only
// state — not persisted.
export type MainMode = "todo" | "notes" | "wiki" | "tags";

export interface CommentEntry {
  // Discriminator within an entity's unified `logs[]` (a `CommentEntry |
  // ItemSystemEntry` union). Absent on blobs / replies written before the union —
  // readers default a missing value to "comment". Replies stay plain comments
  // (never system), so the field is optional rather than required.
  kind?: "comment";
  id: string;
  body: string; // Markdown
  createdAt: string; // ISO
  editedAt?: string | null; // set when edited; absent/null if never edited
  // "Favorite" mark for later Markdown review (SPEC#timeline). Display-only — no
  // milestone, no sorting/filtering. Surfaces as a ⭐ prefix in the daily-log
  // export. Optional: blobs written before this field read back as falsy. Only
  // exercised for Timeline replies today; per-item comments may carry it but the
  // per-item UI / codec ignore it.
  important?: boolean;
  // One-level thread of replies hung off a top-level comment (Slack-style),
  // mirroring ActivityLogEntry.replies. Replies themselves never carry
  // sub-replies. Absent on blobs written before this field — readers default a
  // missing value to []. Comments are stored opaquely (the store treats the
  // array as a value), so this needs no schema migration.
  replies?: CommentEntry[];
}

// A system milestone line shown inline in an entity's `logs[]` (the durable,
// per-entity twin of a Timeline `SystemLogEntry`). Curated mutations dual-write:
// the full `SystemLogEntry` lands in the day-scoped Timeline `logs[]` (the
// machine-filterable, clickable record), and this lighter copy lands on the
// subject's own `logs[]` as durable history (SPEC#timeline). Lossy on disk by
// design (SPEC#persistence): only `message` round-trips — `link` is kept for the
// live session but absent after reload, and `type`/`subjectTitle` are dropped
// (the Timeline copy keeps them). Read-only, like its Timeline twin.
export interface ItemSystemEntry {
  kind: "system";
  id: string; // hqid7 newString() — minted fresh on parse, like comment ids
  createdAt: string; // ISO 8601 — when it happened
  message: string; // pre-rendered human line ("Moved task 'X' to Week")
  link?: LogLink | null; // live-session navigation target; absent after reload
}

// An entity's unified per-item log: human comments interleaved with curated
// system milestones, ordered by `createdAt`. Shared by TodoItem / WikiPage /
// DailyTask (the Comments pane's backing list).
export type EntryLog = CommentEntry | ItemSystemEntry;

export interface TodoItem {
  id: string;
  title: string;
  description: string; // Markdown (Lexical-edited) — supplementary info shown under the title
  notes: string; // Markdown (Lexical-edited) — the item's long-form body
  // Per-item log: comments + curated system milestones, ordered by createdAt
  // (SPEC#timeline). Was `comments`; now a `CommentEntry | ItemSystemEntry` union.
  logs: EntryLog[];
  status: Status;
  horizon: Horizon;
  archivedAt: string | null; // ISO, set when horizon === "archived"
  // ISO, stamped when status transitions *into* `waiting`, cleared when it leaves
  // (mirrors `archivedAt`). Drives the "Nd waiting" age label — counting from when
  // the item entered waiting, not from the last edit (which `updatedAt` tracks).
  waitingSince: string | null;
  // ISO, stamped when status transitions *into* `done`, cleared when it leaves
  // (mirrors `waitingSince`). Unlike a DailyTask's append-once `completedAt`, this
  // always reflects the *latest* completion so the end-of-day summary's
  // "done today" counts and longest-haul stat stay accurate after a reopen.
  completedAt: string | null;
  // ISO, stamped when status transitions *into* `dropped`, cleared when it leaves
  // (mirrors `completedAt`). `dropped` is the "decided not to do" terminal state —
  // not an accomplishment, so it is tracked apart from `completedAt` and never
  // feeds the "done today" counts. Like `done`, a dropped item is archived at end
  // of day (SPEC#status-and-horizon).
  droppedAt: string | null;
  starred: boolean;
  // Optional Eisenhower-style axes, each a plain 2-state flag defaulting to
  // `false` (= unset). Independent of `starred` (which stays a separate "pinned"
  // concept) and `horizon` (intent/time scoping). Display-only indicators on the
  // row — they never drive sorting, filtering, or any logic.
  urgent: boolean;
  important: boolean;
  size: Size | null; // null = no size assigned
  // Free-text due date shown as a glanceable pill on the row (SPEC#due). Not a
  // structured date — it never drives sorting, overdue colouring, or any time
  // logic; it is a display-only label distinct from `horizon` (intent vs.
  // external deadline). `null` (or empty) means no due date and renders nothing.
  due: string | null;
  tags: string[];
  parentId: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// A standalone Wiki page (SPEC#wiki). Named long-form notes, addressed by
// `name` (the `[[Name]]` wikilink target) and backed by a single Markdown file
// in the vault (`wiki/<slug(name)>.md`). The page mirrors the Daily task notes
// surface: a long-form `body` plus free-form `tags` and threaded `comments`
// (same shape as an item/dailyTask). Distinct from an item's `wiki` field: these
// are global, not attached to any task. Not day-scoped, never archived. `name`
// is supplied by the caller (the route / wikilink), not stored in the file.
//
// File format (see wikiMarkdown.ts): when `tags` and `comments` are both empty
// the file is the `body` verbatim — no Todaily frontmatter — so plain pages
// interoperate cleanly with Obsidian (the filename is the identity, like an
// Obsidian note). When either is non-empty the file gains a `tags:` frontmatter
// line and a trailing `## Comments` section.
export interface WikiPage {
  name: string; // the page name (wikilink target); == the file's slug on disk
  body: string; // the file's Markdown content (Lexical-edited)
  tags: string[]; // free-form labels, same shape as an item/daily task's `tags` (SPEC#model)
  logs: EntryLog[]; // per-page log: comments + system milestones (SPEC#timeline)
  // "Pinned" mark mirroring a TodoItem's `starred` — toggled from the Wiki index
  // row or the page header. Optional (like `createdAt`/`updatedAt`): a page authored
  // in Obsidian, or one saved before this field, has no `starred:` frontmatter and
  // reads back as unset — treated as `false`. When true, it is the one extra managed
  // frontmatter line (`starred: true`) alongside `tags:` (see wikiMarkdown.ts).
  starred?: boolean;
  // Filesystem-derived timestamps from the page's `wiki/<slug>.md` file, attached
  // by the store on read (birthtime / mtime). A wiki page has no Todaily
  // frontmatter, so the file's stat is the source of truth — there is nothing to
  // serialize. Absent for a not-yet-saved page; ignored on write.
  createdAt?: string; // ISO
  updatedAt?: string; // ISO
}

// A new item before the store assigns the server-owned fields. The store mints
// `id` (via hqid7's newString) and stamps `createdAt`/`updatedAt` (SPEC#storage).
export type NewTodoItem = Omit<TodoItem, "id" | "createdAt" | "updatedAt">;

// The item-mutation callback bundle a Task surface (DetailPage, and the rows it
// renders) needs from its host. Like `CommentOps`, App builds one bundle and
// passes it as a single prop instead of nine — but these stay id-taking (not
// pre-bound) since the same bundle drives both the page's own item and its
// subitem rows. Field/structure callbacks (`onAddSubitem`, `onPromote`,
// `onOpen`, `onRestore`) stay separate — they're navigation/structure, not
// field edits.
export interface ItemOps {
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeParent: (id: string, parentId: string | null) => void;
  onChangeSize: (id: string, s: Size | null) => void;
  onChangeDue: (id: string, due: string | null) => void;
  onToggleStar: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onToggleDone: (id: string) => void;
  onDelete: (id: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
}

// The note-editing callbacks for a Task surface — the description (supplementary
// line under the title) and the long-form notes body. Bundled alongside
// `ItemOps` so App hands DetailPage one note prop instead of two.
export interface NoteOps {
  onChangeDescription: (id: string, md: string) => void;
  onChangeNotes: (id: string, md: string) => void;
}

// A daily task in the day-scoped right-pane list (SPEC#daily-tasks). Each line of
// the registration popover (markers like `- ` / `- [ ] ` stripped) becomes one
// DailyTask; the title links to its notes page (long-form `notes` Markdown +
// threaded `comments`, mirroring an item's note surface). Day-scoped — at end of
// day the pipeline inlines each daily task into that day's `daily/<date>/` log
// (there are no per-task files) and then clears the day's list (like `logs`).
// `comments` reuses the item CommentEntry shape; the store mints `id` and stamps
// `createdAt` / `updatedAt`.
export interface DailyTask {
  id: string;
  title: string;
  // Manual completion flag toggled by the row's leading checkbox — a human marks
  // a daily task done (deliberately not derived from the clock).
  done: boolean;
  // ISO, stamped on the first false→true completion and then **never cleared** —
  // it doubles as the append-once idempotency guard for the `dailyTask.done` system
  // log entry (the store appends one entry the first time `completedAt` is set).
  // Unchecking and re-checking never re-fires the entry.
  completedAt: string | null;
  notes: string; // Markdown notes body (Lexical-edited)
  // Importance flag, mirroring a TodoItem's `starred` — toggled from the row /
  // notes page (and the `*` key in the DailyTasks region).
  starred: boolean;
  tags: string[]; // free-form labels, same shape as an item's `tags` (SPEC#model)
  logs: EntryLog[]; // per-daily-task log: comments + system milestones (SPEC#timeline)
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// The unified Timeline pane log. One append-only array
// `logs[]` holds both **Activity log** entries (typed, editable) and **System
// log** entries (generated, immutable). They live and sort the same way; only
// presentation and editability differ. Day-scoped — the end-of-day export
// removes the day's entries from the blob (SPEC#timeline).

// A click target for a system line — feature-agnostic (resolved by `kind`).
export interface LogLink {
  kind: "item" | "daily-task" | "wiki"; // extend as features are added
  // The subject's id, or — for `wiki` — its page name (the `[[Name]]` target /
  // `#/wiki/:name` route), since a wiki page is addressed by name, not an id.
  id: string;
}

// Namespaced machine category, so consumers (e.g. the daily-log Created/
// Completed sections) can filter without parsing `message`. A closed literal
// union — a new feature adds its `<feature>.<event>` values here.
export type LogType =
  | "item.created"
  | "item.done"
  | "item.dropped"
  | "item.status"
  | "item.archived"
  | "item.restored"
  | "item.horizon"
  | "item.promoted"
  | "item.nested"
  | "item.tags"
  | "item.starred"
  | "item.deleted"
  | "daily-task.created"
  | "daily-task.done"
  | "daily-task.tags"
  | "daily-task.starred"
  | "daily-task.deleted"
  | "wiki.created"
  | "wiki.tags"
  | "wiki.starred"
  | "wiki.deleted"
  | "command.run";

// An Activity log entry (SPEC#timeline) — a human-authored, free, global, editable
// line in the Timeline pane. Distinct from a per-item `CommentEntry` (scoped to
// one item).
export interface ActivityLogEntry {
  kind: "activity";
  id: string; // hqid7 newString()
  createdAt: string; // ISO 8601
  body: string; // Markdown (Lexical-edited)
  editedAt: string | null; // set when edited; null if never edited
  // "Favorite" mark for later Markdown review (SPEC#timeline). Display-only — fires
  // no milestone, drives no sorting/filtering (like the item `urgent`/`important`
  // axes). Surfaces as a ⭐ prefix in the daily-log export. Optional: blobs written
  // before this field read back as falsy.
  important?: boolean;
  // Reserved for a later logical-delete switch (SPEC#non-goals). The first cut deletes
  // physically (drop from logs[]), so this stays null in practice for now.
  deletedAt: string | null;
  // One-level thread of sub-comments hung off this entry (Slack-style replies).
  // Only Activity log entries carry replies; System log entries never do. Reuses the shared
  // `CommentEntry` shape (id + body + createdAt). A blob written before this field
  // reads back without it — readers default a missing value to `[]`.
  replies: CommentEntry[];
}

// A generated, immutable milestone line (item create/done/archive/delete, dailyTask
// completion, …). Never edited or removed; survives its subject being changed or
// deleted (the entry is its own record). `message` is pre-rendered at emit time so
// the timeline and renderer stay dumb.
export interface SystemLogEntry {
  kind: "system";
  id: string; // hqid7 newString()
  createdAt: string; // ISO 8601 — when it happened
  type: LogType; // machine category
  message: string; // pre-rendered human line ("Completed daily task 'Standup'")
  link: LogLink | null; // where a click navigates
  subjectTitle: string | null; // subject's title at event time (deleted-subject fallback)
}

export type LogEntry = ActivityLogEntry | SystemLogEntry;

export const STATUS_ORDER: Status[] = [
  "inbox",
  "ongoing",
  "doing",
  "waiting",
  "done",
  "dropped",
];

// The T-shirt sizes in ascending order — every `Size` value. Used to
// validate a hand-edited vault file's `size:` field (itemMarkdown.ts).
export const SIZE_ORDER: Size[] = ["XS", "S", "M", "L", "XL", "XXL"];

// The terminal statuses — work that has left the active flow and is archived at
// end of day (SPEC#status-and-horizon). `done` is the accomplishment; `dropped`
// is the "decided not to do" twin. Counts/streaks key off `done` alone, but the
// end-of-day archive retires both.
export const TERMINAL_STATUSES: Status[] = ["done", "dropped"];
// The *tabbed* horizons — drives the board's Today/Week/Someday tabs, the
// kanban/horizon columns, and the all-horizons board. `archived` AND `cold` are
// intentionally excluded: both are reached via their own icon button, not a tab
// (see Horizon above). For the set a user can *move* an item to, use
// HORIZON_PICK_ORDER (which adds cold).
export const HORIZON_ORDER: ActiveHorizon[] = ["today", "week", "someday"];

// The horizons offered by the per-item horizon picker (kebab menu / detail
// page): every non-terminal horizon, so an item can be sent to (or pulled out
// of) Cold. `archived` is excluded — archiving happens at end of day, not via
// the picker. Superset of HORIZON_ORDER by `cold`.
export const HORIZON_PICK_ORDER: ActiveHorizon[] = [
  "today",
  "week",
  "someday",
  "cold",
];

export const STATUS_LABEL: Record<Status, string> = {
  inbox: "Inbox",
  ongoing: "Ongoing",
  doing: "Doing",
  waiting: "Waiting",
  done: "Done",
  dropped: "Dropped",
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  today: "Today",
  week: "Week",
  someday: "Someday",
  cold: "Cold",
  archived: "Archived",
};

// --- Store-shared value types (used by the mutation core + the storage seam) ---
//
// These live here (not in client/store/types.ts) because the shared mutation
// core (client/domain/storeCore.ts) returns/consumes them, and the core must
// stay free of any `client/store` dependency. `client/store/types.ts` re-exports
// them so existing import paths keep working.

// A lightweight reference to a standalone Wiki page, for the Wiki index view
// (SPEC#wiki). Only the page `name` (round-trips back to its file via
// `vault.wikiPath`) and `updatedAt` (file mtime); the body is NOT read. The full
// page is fetched on demand via `getWiki(name)` when one is opened.
export interface WikiRef {
  name: string;
  updatedAt: string; // ISO (file mtime)
  // Whether the page is starred (its `starred: true` frontmatter). Computed by the
  // list scan so the Wiki index can float starred pages to the top without opening
  // each page (SPEC#wiki).
  starred: boolean;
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
  items: TodoItem[]; // active items whose `tags[]` includes the tag
  wiki: WikiRef[]; // wiki pages whose `tags:` frontmatter includes the tag
  dailyTasks: DailyTask[]; // day-scoped dailyTasks whose `tags[]` includes the tag
  notes: ActivityLogEntry[]; // day-scoped log notes whose body mentions `#tag`
}

// The working-day session: the renderer reads this to drive the empty-state
// greeting (morning vs. just-after-EOD) and the `Start day` affordance. Distinct
// from the day-scoped streams — it persists `startedAt` in the blob, while
// `canUndoEndOfDay` / `lastSessionDay` are session-only.
export interface SessionState {
  startedAt: string | null; // ISO; null = no session yet
  canUndoEndOfDay: boolean; // an EOD this session can still be undone
  lastSessionDay: string | null; // YYYY-MM-DD finalized by the last EOD (session-only)
}
