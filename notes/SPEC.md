# Todaily — Specification

A keyboard-friendly (eventually), mouse-first personal productivity app that
combines a **Timeline pane** (a Slack-style running stream of **Activity log**
and **System log** entries) with **TODO management**. Task items live on two
orthogonal axes — **status** (workflow) and **horizon** (when) — presented as
two interchangeable board views (list / kanban) plus a full-page detail view.
The window is laid out **`Rail │ center column │ Meeting pane`**: a thin left
**Rail** (§5.1), a **center column** whose **Main pane** (the board, or a Task
item / Wiki page / Meeting item detail) sits over a **Sub pane** (the **Timeline
pane**, with the **Composer** pinned below), and a right-hand **Meeting pane**
(§5.11); see §5.10. The canonical word for each pane, entity, and entry is in
[GLOSSARY.md](GLOSSARY.md) — this spec uses those terms. A standalone Wiki —
named pages linked by `[[Name]]` from any Markdown editor — is now built (§6.7);
each Task item also keeps its own `notes` field for task-scoped long-form
content (§3.1).

This document is the implementation spec. The current code under
[client/mock/](../client/) is a **throwaway UX prototype** with in-memory dummy
data; it defines the intended look and interactions. This spec promotes that
prototype to a real, persisted app.

> **This English document is canonical.** `SPEC.ja.md` is a translation that may
> lag; on any conflict, this file wins.
>
> Status of this doc: agreed decisions are marked normative ("MUST"/"SHALL").
> Items under **Open / polish** are intentionally unresolved.

---

## 1. Goals & non-goals

**Goals**

- Single-user, local-first personal task manager **plus a Timeline pane** — a
  Slack-style running stream that interleaves the user's own **Activity log**
  entries with **System log** "milestone" entries derived from task changes
  (§3.7, §5.10).
- Ships as an **Electron desktop app**; the renderer talks to the main process
  through a single storage abstraction.
  - **Primary: a JSON file** on disk, owned by the Electron main process
    (`ipc` mode).
  - **Demo (optional, currently spec'd out): `localStorage`**, fully static,
    deployable to GitHub Pages (`local` mode). Cheap to revive because it shares
    the JSON blob shape — see §4.3 / §6.4.
- Mouse-first interaction; full keyboard control added later.
- Native desktop integration (global-hotkey quick-capture, tray, notifications).
- Track **when** key milestones happen — a curated event log (created / done /
  archived / deleted) surfaced as System log entries in the Timeline pane (§3.5).

**Non-goals (for now)**

- Multi-user, accounts, real-time sync, sharing.
- Sync/migration *between* storage modes (each mode owns its own data).
- Two-way reconciliation with externally-edited files; export to Obsidian / AI
  agents is **one-way** for now (§6.2 note, §8). **Narrow exception:** archived
  items live only as Markdown files (evicted from the working-set JSON), so the
  app reads those files back to browse / restore them — an app-internal read
  path, not general external-edit sync (§5.9 / §6.2 / PLAN-FILE-STORAGE.ja.md).
- Two-way reconciliation of externally-edited Wiki files. The standalone Wiki
  is **built** (§6.7), but writing/reading is app-driven (`wiki/<slug>.md` is the
  store, not a synced external doc); editing those files outside the app is not a
  supported round-trip.
- Mobile/touch-optimized drag & drop.
- Arbitrary sub-todo nesting (single level only — see §3.4).

---

## 2. Concepts

The model has **two orthogonal axes**:

| Axis        | Values                                   | Meaning                       |
| ----------- | ---------------------------------------- | ----------------------------- |
| **Status**  | Inbox → Ongoing → Doing → Waiting → Done     | Workflow state of the item    |
| **Horizon** | Today / Week / Someday / Archived        | When the user intends to act (Archived = retired, terminal — §3.3) |

The **List** and **Kanban** views are two lenses over the same data:

- **List** groups/orders within one horizon; status shown as an inline pill.
- **Kanban** shows one horizon split into status columns.

The horizon is chosen by tabs; the view (list/kanban) is a toggle. Both are
equal first-class views.

Beyond the board, the app keeps a third surface — the **Timeline pane** (§5.10):
a day-scoped, Slack-style stream that mixes the user's own **Activity log**
entries with **System log** "milestone" entries derived from task changes (§3.5,
§3.7) — flanked by a day-scoped **Meeting pane** listing the day's **Meeting
items**, each with its own notes (§3.8, §5.11). The **Sub pane**'s Timeline pane
can swap (via a Rail toggle, §5.1) to a day-scoped **daily note** (§3.9, §5.12):
one free-form document for the day, edited in the Main pane over the
still-visible Timeline pane. The Timeline pane's entries, the meetings, and the
daily note are all day-scoped and fold into the daily Markdown file at
end-of-day (§8).

---

## 3. Domain model

### 3.1 `TaskItem` (the **Task item** entity)

| Field        | Type                                   | Notes                                                        |
| ------------ | -------------------------------------- | ------------------------------------------------------------ |
| `id`         | string (hqid7)                         | Generated client-side via `client/lib/hqid7.ts` `newString()` — UUIDv7 as a 23-char sortable Base58 string. |
| `title`      | string                                 | Required, non-empty.                                         |
| `description` | string (Markdown)                      | Supplementary info shown under the title, like a subtitle. Edited via a **Lexical** (markdown) editor — see §5.5. |
| `notes`      | string (Markdown)                      | The item's long-form body. Lexical (markdown) editor.        |
| `comments`   | `CommentEntry[]`                            | Threaded notes; each body is Markdown (Lexical). See §3.6.   |
| `status`     | `Status`                               | See §3.2. Default `inbox`.                                   |
| `horizon`    | `Horizon`                              | See §3.3. Default `today`.                                   |
| `archivedAt` | ISO 8601 string \| null                | Set when `horizon` becomes `archived`; `null` otherwise. Orders the Archived list. See §3.3. |
| `starred`    | boolean                                | Importance flag.                                             |
| `size`       | `'XS' \| 'S' \| 'M' \| 'L' \| 'XL' \| 'XXL' \| null` | Optional effort estimate.                              |
| `tags`       | string[]                               | Free-form labels, unique per item.                          |
| `parentId`   | string \| null                         | Single-level only (§3.4).                                    |
| `sortOrder`  | number (REAL)                          | Ordering among siblings (§5.3).                              |
| `createdAt`  | ISO 8601 string                        |                                                              |
| `updatedAt`  | ISO 8601 string                        | Touched on every field change.                               |

`notes` and `comments` are **separate** from `description`. All three are edited
with the same Lexical Markdown editor (§5.5); persistence in §6.6.

### 3.6 `Comment` (a **Comment entry**)

| Field       | Type            | Notes                          |
| ----------- | --------------- | ------------------------------ |
| `id`        | string (hqid7)  | `newString()`.                 |
| `body`      | string (Markdown) | Lexical-edited.              |
| `createdAt` | ISO 8601 string |                                |

Comments are append + delete in the prototype (no editing yet).

### 3.2 `Status`

Ordered enum (drives kanban column order and the status menu):

```
inbox   "Inbox"     workflow: just captured
ongoing "Ongoing"   started/committed, but not pushing on it right now
doing   "Doing"     currently being worked on (over a broad window, not this exact instant)
waiting "Waiting"   blocked on someone/something else
done    "Done"      completed
```

- `doing` is a **status value**, not a max-1 focus flag. Multiple Task items
  MAY be `doing` at once. (This is a deliberate change from an earlier `now`
  flag-based idea; if a "single in-progress" constraint is wanted later it can
  be layered on top.)
- The checkbox at the row head is a shortcut: checking it sets `done`,
  unchecking restores `inbox`. The status pill can set any value, including
  `done`. The slight redundancy is intentional and accepted.
- Labels are English (UI language is English; see §5.7).

### 3.3 `Horizon`

```
today    "Today"
week     "Week"
someday  "Someday"
archived "Archived"    terminal — retired from the active board
```

The board shows exactly one horizon at a time. Moving an item to another horizon
removes it from the current board view (expected).

`archived` is a **terminal, mutually-exclusive** horizon — not a separate axis.
An item is in exactly one of Today / Week / Someday / Archived, so "Today *and*
archived" cannot exist; an archived item simply has no active horizon to remember.
Archiving is therefore an ordinary horizon move (it reuses the horizon-change
mutation, and an item leaving the board is the same §3.3 semantics as any other
move). In practice only `done` items are archived.

- Setting `horizon = archived` SHALL stamp `archivedAt` (§3.1) with the current
  time; restoring SHALL reset `archivedAt = null`.
- While archived, `status` is **frozen** (the item is read-only — §5.9), and the
  Archived list orders by `archivedAt` newest-first, independent of `sortOrder`.
- **Restore** returns an item to the active board as `status = inbox`,
  `horizon = today`, `archivedAt = null`. The pre-archive horizon is intentionally
  not preserved.
- **Archiving is decided at the top level.** End-of-day (§5.10) archives `done`
  items that have no parent, cascading to **all** of their children. A done
  **child** (a subitem, §3.4) is *never* archived on its own — its accomplishment
  stays visible under its parent until the parent itself is done, at which point
  the whole tree is retired together. This keeps a finished subtask's record (and
  its parent context) on the board instead of vanishing the night it is checked
  off.

### 3.4 Sub-todos (single level)

- An item MAY have children via `parentId`.
- **Exactly one level**: a child MUST NOT itself have children. The store SHALL
  reject (or ignore) attempts to parent an item to a child.
- A child whose parent is filtered out of the current view is surfaced as a
  top-level row (orphan fallback) — see `listTree` in
  [selectors.ts](../client/mock/selectors.ts).
- "Break a sub-list out" (promote a child to its own top-level item) =
  set `parentId = null`. (Not yet wired in the prototype.)

### 3.5 `SystemLogEntry` — curated milestone log (**System log** entries)

Key task milestones are recorded as **System log** entries: immutable, generated
lines that share the one day-scoped `logs[]` array with **Activity log** entries
(§3.7) and render in the **Timeline pane** (§5.10). This is a **curated**
log, not a full-field audit — only a handful of milestones are emitted, and each
carries its own **pre-rendered `message`** so nothing downstream has to re-derive
wording. (PLAN-UNIFIED-LOG.md folded the earlier separate `events[]` / `ItemEvent`
stream into this union; PLAN-FILE-STORAGE.ja.md §3 had already cut it down to
curated-only.)

| Field          | Type              | Notes                                                                 |
| -------------- | ----------------- | --------------------------------------------------------------------- |
| `kind`         | `"system"`        | Discriminates from Activity log entries (§3.7) within the shared `logs[]`. |
| `id`           | string (hqid7)    | `newString()`.                                                        |
| `createdAt`    | ISO 8601 string   | When the milestone happened (orders the timeline).                    |
| `type`         | `LogType`         | Machine category — see below.                                         |
| `message`      | string            | Pre-rendered human line, e.g. `"Marked 'Buy milk' as Done"`.          |
| `link`         | `LogLink \| null` | `{ kind: "item" \| "meeting", id }` — where a click navigates.        |
| `subjectTitle` | string \| null    | Subject's title at event time (resolves a now-deleted subject).       |

- **`LogType` — the only milestones recorded:**
  - `item.created` — on insert (`"Created '<title>'"`).
  - `item.deleted` — on delete (`"Deleted '<title>'"`; `subjectTitle` lets the
    timeline label an item that is already gone).
  - `item.done` — when an `update` sets `status` to `done` (`"Marked '<title>' as Done"`).
  - `item.archived` — when an `update` moves an item to the `archived` horizon
    (`"Archived '<title>'"`; `archivedAt` is a derived stamp, not separately logged).
  - `meeting.done` — the first time a meeting is completed (§3.8).
- **No full-field audit.** No per-field diffing; no `title` / `description` / `size` /
  `starred` / `parentId` / tag events; no per-item audit read API (removed from
  `TodoStore` — §4.1). The factory is `curatedSystemEntries(prev, next, at)` (plus
  `meetingDoneEntry`) in `client/domain/events.ts`.
- **Immutable.** System log entries are never edited or deleted (`editLog` / `removeLog`
  reject `kind === "system"`); only Activity log entries are mutable (§3.7).
- Recording MUST be atomic with the item write (one synchronous block, same as
  the blob write — §6.2).
- **Day-scoped.** Like Activity log entries (§3.7), System log entries live in
  `logs[]` for the current day only; the end-of-day export (§8) writes the day's
  entries out and clears them (§6.2).

### 3.7 `LogEntry` — Timeline pane entries (`ActivityLogEntry | SystemLogEntry`)

The **Timeline pane**'s stream (§5.10) is **one array** of `LogEntry`s,
discriminated by `kind` (PLAN-UNIFIED-LOG.md):

```ts
type LogEntry = ActivityLogEntry | SystemLogEntry; // client/domain/types.ts
```

- **`SystemLogEntry`** (`kind: "system"`, §3.5) — a **System log** entry: a
  generated milestone, immutable.
- **`ActivityLogEntry`** (`kind: "activity"`) — an **Activity log** entry: a free, global,
  **editable** note the user types into the **Composer** (§5.10), distinct from a
  per-item **Comment entry** (`Comment`, §3.6, scoped to one item):

| Field       | Type             | Notes                                        |
| ----------- | ---------------- | -------------------------------------------- |
| `kind`      | `"user"`         | Discriminates from System log entries (§3.5). |
| `id`        | string (hqid7)   | `newString()`.                               |
| `body`      | string (Markdown)| Lexical-edited.                              |
| `createdAt` | ISO 8601 string  |                                              |
| `editedAt`  | ISO 8601 \| null | Set when edited; `null` if never edited.     |
| `deletedAt` | ISO 8601 \| null | Reserved (logical vs physical delete — §8).  |
| `replies`   | `CommentEntry[]`      | One-level thread of sub-comments (below).    |

- **Replies (one-level threads).** An Activity log entry carries a
  `replies: CommentEntry[]` — a Slack-style, **single-level** thread (replies have no
  replies). Each reuses the shared `Comment` shape (the **Comment entry** of §3.6:
  `id` + `body` + `createdAt`) and is independently editable/deletable. Replies hang
  **only** off Activity log entries; **System log entries (§3.5) carry none.** They
  render indented under their entry in the Timeline pane (§5.10) and as nested
  bullets under it in the daily-log export (§8). The store mints each reply's
  `id` / `createdAt` (`appendLogReply` / `editLogReply` / `removeLogReply`,
  §4.1); a missing `replies` on a pre-existing entry reads back as `[]`.
- Activity log entries MAY be edited and deleted; **System log entries (§3.5) MAY NOT.**
- Both kinds share the day-scoped `logs[]` array. The Timeline pane is
  **day-scoped** (§5.10): on the end-of-day export (§8) the day's entries are
  written to a Markdown file and then **removed from the JSON blob** — the file
  becomes their store. `items` / `meetings` files are written by the same pipeline.
- `store.timeline()` returns the day-filtered, time-sorted `LogEntry[]` **directly**
  — there is no merge step: `buildTimeline` just filters `logs[]` by local day and
  sorts by `createdAt` (§4.1).

### 3.8 `MeetingItem` — day-scoped **Meeting item** + notes

A meeting attended that day, shown in the **Meeting pane** (§5.11) with its own
notes page (`#/meeting/:id`). Like `LogEntry` (§3.7) a Meeting item is
**day-scoped**: it lives in the working-set JSON only for the current day, and
the end-of-day export (§8) mirrors it to a `meeting/YYYYMM/` Markdown file and
clears it from JSON.

| Field         | Type             | Notes                                                                  |
| ------------- | ---------------- | ---------------------------------------------------------------------- |
| `id`          | string (hqid7)   | `newString()`.                                                         |
| `title`       | string           | Required.                                                              |
| `done`        | boolean          | Manual completion flag, toggled by the row checkbox (not clock-derived). |
| `completedAt` | ISO 8601 \| null | Stamped on the **first** `false → true` completion and **never cleared** — it doubles as the append-once guard for the `meeting.done` system log entry. |
| `notes`       | string (Markdown)| Notes body; Lexical-edited (§5.5).                                     |
| `tags`        | `string[]`       | Free-form labels, same shape + editor as an item's `tags` (§3.6).      |
| `comments`    | `CommentEntry[]`      | Threaded notes, same shape as items (§3.6).                            |
| `createdAt`   | ISO 8601 string  | Drives the file's month folder + day stamp (§6.2).                     |
| `updatedAt`   | ISO 8601 string  | Touched on every field change.                                         |

- **Completion is a milestone, recorded once.** The first time `done` goes
  `false → true` (guarded by `completedAt == null`), the store stamps
  `completedAt` and appends **one immutable System log entry** of type
  `meeting.done` (`"Completed meeting '<title>'"`, linking the meeting) to the
  day's Timeline pane. Unchecking and re-checking touches neither `completedAt`
  nor the log, so the milestone fires exactly once (PLAN-UNIFIED-LOG.md §5.2).
  System log entries are unified `LogEntry` rows tagged `kind: "system"` (§3.5).
- **Not a TODO item.** A meeting has no `status` / `horizon` / `starred` / `size`
  / `tags` / `parentId` / `sortOrder` — it is a separate day-scoped entity, never
  archived (the file *is* the durable record). It is created from a small
  registration popover (one title per line), renamed/deleted in place, and
  completed via its checkbox (§5.11).

### 3.9 Daily note — day-scoped free-form notes buffer

A single free-form Markdown document scoped to the current day (PLAN-DAILY-NOTES.md),
distinct from the **Timeline pane**'s stream (§3.7): the Timeline pane is an
append-only stream of discrete entries (Activity log + System log), the daily
note is **one editable document** for reflective, restructurable prose. Like
`LogEntry` (§3.7) / `MeetingItem` (§3.8) it is
**day-scoped** — it lives in the working-set JSON as a single `notes: string`
field (§6.2), and the end-of-day export (§8) writes it into the daily Markdown
file (as lede prose, before the auto-generated sections) and then clears it back
to `""`.

- One Markdown string per day; **no headings/sections imposed** (free-form).
  Lexical-edited (§5.5), so `[[wikilink]]` (§6.7) works inside it.
- Read/written through `store.getDailyNotes()` / `saveDailyNotes(body)` (§4.1) —
  renderer-driven, autosaved (debounced) on edit like a Wiki page, with **no
  `store-changed` broadcast** (§6.3).
- Surfaced as the **Daily notes view** (§5.12), a full-page document (like the
  Meeting notes page, §5.11) that takes over the **Main pane** in Notes mode,
  toggled from the Rail (§5.1). It is distinct from `MeetingItem.notes` (§3.8,
  per-meeting) and a Task item's `notes` / `description` (§3.1).

---

## 4. Persistence abstraction

The single most important architectural piece: **one interface, two
implementations**, selected at build time.

### 4.1 `TodoStore` interface (client-facing)

```ts
export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<TaskItem[]>;
  get(id: string): Promise<TaskTaskItem | null>;
  // (No `events(itemId)` audit read API — the milestone log is curated and is
  // surfaced only through `timeline()`; the full-field audit log was removed,
  // §3.5.)

  // Writes — each write also appends the appropriate curated system log entries (§3.5).
  create(input: NewTaskItem): Promise<TaskItem>;
  update(id: string, patch: Partial<TaskItem>): Promise<TaskItem>;
  remove(id: string): Promise<void>;

  // Reorder top-level siblings (or children of one parent).
  reorder(orderedIds: string[]): Promise<void>;

  // Timeline pane (§3.7, §5.10): timeline read + Activity log CRUD.
  timeline(): Promise<LogEntry[]>; // day-filtered, time-ordered logs[] (Activity log + System log)
  appendLog(body: string): Promise<LogEntry>;
  editLog(id: string, body: string): Promise<LogEntry>;
  removeLog(id: string): Promise<void>;

  // Meetings (Meeting pane, §3.8 / §5.11). Day-scoped like the Timeline pane:
  // the end-of-day pipeline mirrors each to a `meeting/YYYYMM/` file and clears
  // the list. `addMeetings` appends from the popover's titles and returns the
  // full list so the renderer can reconcile; a first `done: false → true`
  // through `updateMeeting` appends one `meeting.done` system entry (§3.8).
  listMeetings(): Promise<MeetingItemItem[]>;
  getMeeting(id: string): Promise<MeetingItem | null>;
  addMeetings(titles: string[]): Promise<MeetingItemItem[]>;
  updateMeeting(id: string, patch: Partial<MeetingItem>): Promise<MeetingItem>;
  removeMeeting(id: string): Promise<void>;

  // Daily note (§3.9, §5.12): a single day-scoped free-form Markdown buffer,
  // autosaved on edit, exported into the daily Markdown file and cleared at
  // end-of-day. Renderer-driven (no store-changed broadcast, §6.3).
  getDailyNotes(): Promise<string>;
  saveDailyNotes(body: string): Promise<string>; // returns the saved body
}
```

- All methods are `async` so every backend shares one calling convention (the
  `ipc` store is genuinely async — it round-trips to the Electron main process;
  the localStorage store resolves immediately).
- `update` takes a partial patch; the store diffs it to append any curated system
  entries (§3.5).
- `NewTaskItem` = `TaskItem` minus server-assigned fields (`id`, `createdAt`,
  `updatedAt`, `sortOrder` may be assigned by the store).
- `timeline()` returns the day-filtered, time-ordered `LogEntry[]` (§3.7): one
  array already mixing Activity log entries (`kind: "activity"`) and System log
  entries (`kind: "system"`), so the UI renders them differently off `kind` with
  no merge.
  There is no separate per-item audit read API — the milestone log is curated at
  write time (§3.5).

### 4.2 Implementations

```
client/store/
  index.ts        // selectStore(): TodoStore  — picks impl from build flag
  types.ts        // TaskItem, LogEntry (ActivityLogEntry | SystemLogEntry), MeetingItem, NewTaskItem, TodoStore
  ipcStore.ts     // IpcStore   → window.todaily → Electron main → JSON file
  localStore.ts   // LocalStore → window.localStorage (demo only; spec'd out)
```

- **`IpcStore`** translates each method into a `window.todaily.*` call exposed by
  the preload bridge, which `ipcRenderer.invoke`s the Electron main process
  (§6.3). Main owns persistence, diffing, system-entry append, and atomic writes.
- **`LocalStore`** keeps the whole dataset in a namespaced localStorage key,
  reuses the shared `domain/` curated-system-entry logic in JS, and persists
  synchronously. Pure client-side → works on GitHub Pages. **Currently spec'd
  out** (§4.3).

### 4.3 Mode selection

A build-time constant selects the implementation; no runtime branching cost.

```ts
// client/store/index.ts
const MODE = import.meta.env.TODAILY_STORAGE ?? "ipc"; // "ipc" | "local"
export const store: TodoStore =
  MODE === "local" ? new LocalStore() : new IpcStore();
```

- Electron app build → `ipc` (default). Talks to main via `window.todaily`.
- Demo / GitHub Pages build → `local` (injected via `define` in the build).
  **Currently spec'd out**; reviving it is purely additive (re-add
  `localStore.ts` + the static build) because `ipc` and `local` share the JSON
  blob shape (§6.4).
- The old `api` mode (bun server + REST + `bun:sqlite`) is **removed**.
- Discipline: keep `selectStore()` and the pure-TS `domain/` split even while
  only `ipc` ships, so `local` can be re-added without a breaking change.

### 4.4 App integration

- `App.tsx` SHALL talk only to `store` — never to `fetch`, `localStorage`, or
  `ipcRenderer` directly.
- The current mock mutators (`patch`, `toggleDone`, `changeStatus`, `addTag`, …)
  map 1:1 onto `store.update(...)`. The optimistic-update pattern: apply to
  local React state immediately, call the store, reconcile on resolve/error.
- **Single source of truth is main.** Besides renderer-initiated writes, main may
  mutate data itself (manual end-of-day archive, future external import) and
  pushes `todaily:store-changed` (§6.3); the renderer re-syncs (simple:
  `store.list()`; a `revision` for delta sync MAY be added later for multi-window).
- Loading: `store.list()` on mount into state.

---

## 5. UI / UX

The prototype under [client/components/](../client/components/) is the
reference. Summary of required behavior:

### 5.1 Board chrome (`Rail` + `BoardOverlay`)

The old top `Toolbar` is gone. Its responsibilities now split between the thin
left **Rail** (the `Rail` component) and the **board overlay header**
(`BoardOverlay`); the shell itself is described in §5.10.

- **Rail** — a thin column (~56px), always present (loading,
  detail, and board states alike). App mark on top (`title="Todaily"`, click →
  `#/`, home); a **Settings** button (a full-screen panel: the vault-root folder
  picker, §6.2, plus the Composer **Enter/Shift+Enter** key assignment
  `enterToSend`, §5.10) and **End of day** on the bottom (§5.10 / §8) — End of day is the single
  `todaily:end-of-day` pipeline: mirror today's items to per-item files, export
  the day's Timeline pane to the daily Markdown file, mirror the day's meetings to
  `meeting/` files, archive `done` top-level items (cascading to their children,
  §3.3) into the file tree, and clear that day's `logs` + `meetings` in one step
  (`ipc`-only; a no-op notice in the `local` demo). An **Undo end of day** button
  appears next to it once an EOD has run, restoring that day's cleared `logs` /
  `meetings` / `notes` from a **session-only, in-memory** snapshot main took just
  before clearing (`todaily:undo-end-of-day`). Undo does **not** un-archive items
  (archiving is one-way, §5.9) and does **not** delete the daily/meeting Markdown
  files EOD wrote (a later EOD overwrites them); the snapshot holds only the most
  recent EOD, is merged back so anything added after EOD survives, and is dropped
  on relaunch. Icon + tooltip only, no
  text labels; the icons are placeholders. A **Todo / Notes mode toggle** sits in
  the middle of the Rail (two icons, the selected one highlighted): it picks the
  **Main pane** content — the board (`BoardOverlay`) floating over the **Timeline
  pane** (Todo mode, §5.10), or the full-page **Daily notes view** (Notes mode,
  §5.12). Mode is renderer state (not persisted; defaults to `todo`).
- **Overlay header (`BoardOverlay`, expanded only)** — **horizon tabs** (Today /
  Week / Someday) + an all-horizons **Horizon** button; **List/Kanban** toggle;
  **★ starred-only** filter; and the **Archived toggle** (an archive-box icon, a
  selection peer of the horizon tabs, **not** a 4th tab — Archived is read-only,
  list-only, no kanban). The horizon tabs and List/Kanban toggle are
  dimmed/disabled on the all-horizons board and while Archived is active.
- Task **capture** is not here: it lives in the **Composer** (§5.10).

### 5.2 List view

Row anatomy, left → right:

```
[grip] [chevron] [star] [checkbox] [status pill]  title …  [Nd waiting] [tags] [size] [horizon] [age] [open ↗]
```

- **grip** (lucide `GripVertical`): drag handle, top-level rows only.
- **chevron**: expand/collapse; present when the item has a description or children.
  Expanding shows the `description` text inline **and** the sub-todos. Collapsed by
  default.
- **star**: click toggles `starred`.
- **checkbox**: quick done toggle.
- **status pill**: click → menu to set any status (Logseq-style).
- **title**: click to **rename in place** (inline `<input>`; Enter / blur commits,
  Esc cancels). The title is NOT a navigation target.
- **open ↗** (lucide `ArrowUpRight`): appears on row hover; navigates to the
  detail page. This is the only way to open the detail page from the list.
- **size** / **horizon** are editable pills (click → menu). Meta order MUST be:
  waiting-elapsed → tags → size → horizon → age. Size and horizon use
  fixed-width pills so positions don't shift.
- All interactive controls show a pointer cursor (`cursor-pointer`); the
  inline-editable title shows a text cursor; the grip shows `grab`. (Plain rows
  no longer use a row-wide pointer cursor.)

### 5.3 Ordering & drag-and-drop

- **List reorder** (`@dnd-kit/sortable`): drag the grip to reorder **top-level**
  items. Children are not independently sortable in the first cut.
- **Kanban** (`@dnd-kit/sortable`, multi-container): a card can be
  **reordered within its column** AND **dragged to another column** (which
  changes its `status`). Both are one gesture. Drop target column highlights;
  a `DragOverlay` renders the lifted card.
- `PointerSensor` with `activationConstraint.distance = 4` so plain clicks still
  work (open detail).
- **Single global order, minimal moves:** list and kanban share one ordering
  (item array order / `sortOrder`). A kanban move repositions only the dragged
  card (next to its new neighbors) and sets its status — it does not re-group the
  whole list. (`onMoveCard(id, toStatus, beforeId, afterId)`.)
- Persistence: reorder produces a new top-level id order → `store.reorder(ids)`.
  Backend assigns `sortOrder`. Implementation note: `sortOrder REAL` with
  midpoint insertion is acceptable; for a single user, rewriting indices on
  reorder is also fine. (Fractional indexing is a possible optimization.)

### 5.4 Kanban view

- One column per status in `STATUS_ORDER` (5 columns). `Doing` column accent =
  violet.
- Column header shows count.
- Card layout (fits the narrow column): title row (star + title); then **one
  line** with status / waiting-elapsed / size / horizon; then a line with tags
  (and age, right-aligned). status / size / horizon are editable pills.

### 5.5 Detail page (full page, hash route)

- Route: `#/item/:id` (hash routing — chosen so the **GitHub Pages** demo works
  with no server rewrites; browser back/forward works).
- **Layout mirrors the Meeting notes page (§5.11):** a fixed header bar (back +
  a "Todo" label), then a fixed title band (star, title, the supplementary
  **description** as a borderless muted subtitle, **Status** pill, **Horizon**
  selector, **Size** pill, **Tags**), then a single scrolling body, then a
  pinned **Comments pane** (the Sub pane, §1). Only the body scrolls.
- **Body:** the **Subitems** list (each navigable, with its own status pill),
  a horizontal divider, then the **Notes** as a borderless, document-style
  long-form editor with no heading.
- **Description, Notes, Comments all use a real Lexical editor.** The author's
  `etude-lexical-markdown` is **vendored** under
  `client/lib/lexical-markdown/` (its `src/`, tests omitted; MIT — see that
  dir's `LICENSE` / `VENDOR.md`), built on the official `@lexical/*` packages.
  It round-trips Markdown (headings, lists, checklists, links, blockquotes,
  horizontal rules, Prism-highlighted code blocks) with history and markdown
  shortcut typing. `components/MarkdownEditor.tsx` is a **thin adapter** over the
  vendored `LexicalMarkdownEditor` that fixes Todaily's prop surface
  (`value` / `onChange` / `editable` / `placeholder` / `minHeight`) and supplies
  the Tailwind `classNames` and Prism languages. The list/kanban rows themselves
  do **not** use Lexical (plain React/CSS); only these rich-text areas do.
- The editor re-controls from `value` (its `ControlledValuePlugin`); callers
  still pass a `key` (item id + field) so navigating between Task items remounts
  cleanly. The Comments-pane **Composer** remounts (bumped key) to clear after posting.
- The vendored editor was extended locally with an `editable` prop for
  read-only rendering (comments, the Archived view).
- Comment entries: read-only `MarkdownEditor` per entry + the **Composer**; add & delete.
- `onChange` is debounced (the editor's `onChangeDebounceMs`, default 100ms), so
  edits no longer persist on every keystroke.

### 5.6 Pills (`MenuPill`)

- Generic click-to-open picker reused by `StatusPill`, `HorizonPill`,
  `SizePill`. Fixed width per kind (no caret). `SizePill` always renders (shows
  "—" when unset) to keep neighbors' positions stable.

### 5.7 Visuals & i18n

- **Icons: `lucide-react`.**
- **UI language: English.** (User preference. The app's *content* — item titles
  etc. — is whatever the user types.)
- Tailwind v4.

### 5.8 Keyboard (deferred)

Mouse-first for the first build. Intended bindings to add later: `j/k` move,
`Space` done, `Enter` open, `t` cycle status, `1/2/3` horizon, `s` star,
`Tab` switch view, `?` help. (A previous prototype had these; they were removed
to keep the first cut mouse-only.)

### 5.9 Archived view

Reached via the Archived toggle in the board overlay header (§5.1), not the horizon tabs.

- **List only.** No kanban (status is frozen, so columns are meaningless). The
  horizon tabs and List/Kanban toggle are disabled while active.
- **Source: the `archived.md` index.** Archived items are evicted from the
  working-set JSON and live only as Markdown files (§6.2 /
  PLAN-FILE-STORAGE.ja.md), so this list is built from the `archived.md` index
  (link + minimal info per row), not from `list()`. Opening an item reads its
  per-item file (parsing frontmatter → `TaskItem`).
- **Read-only rows, minimal meta.** No inline rename, no pills, no drag reorder.
  Each row shows `title` + `archivedAt` only; the frozen `status` / `size` /
  `tags` are **not** shown in the list (they stay in the item's file and are
  visible on the read-only detail page). Ordered by `archivedAt`, newest first.
- **Detail is reachable but read-only.** The `open ↗` affordance still navigates
  to `#/item/:id`; the detail page renders read-only (view title / description /
  notes / comments / subitems, no editing) so the user can review an archived
  item's notes without un-archiving it.
- **Restore** is the one mutation available: a control per row (and on the
  read-only detail page) returns the item to the active board as `status = inbox`,
  `horizon = today`, `archivedAt = null` (§3.3). Once restored it is fully
  editable again.

### 5.10 Timeline pane (Slack-style stream)

The window is the **`Rail │ center column │ Meeting pane`** shell (§1): a thin
left **Rail** (`Rail`, §5.1), a **center column**, and the right-hand **Meeting
pane** (§5.11). In Todo mode the center column's **Sub pane** is the **Timeline
pane** — the always-present base of the column (full height); the TODO board
(§5.1–§5.4) is the **Main pane**, a **collapsible overlay** (`BoardOverlay`) that
floats down from the top *over* the Timeline pane (z-index, not layout flow), so
collapsing it reveals the Timeline pane fully underneath and its scroll position
is never disturbed by open/close. The detail page (§5.5) renders **in the center
column** (the Rail stays), on the existing `#/item/:id` route.

The Rail's Todo/Notes toggle (§5.1) picks the **Main pane** content: in **Todo
mode** the board floating over the Timeline pane (this section); in **Notes
mode** the full-page **Daily notes view** (§5.12), which keeps the **Timeline
pane + Composer** pinned at its bottom as the Sub pane (like the Meeting notes
page's Comments pane, §5.11).

- **Collapsible TODO overlay.** Collapsed, the Main-pane board shows only a
  one-line handle — `▼ {Horizon} ({done}/{all})`, scoped to the currently
  selected horizon (or `Archived (N)` for the Archived lens) — so the Timeline
  pane gets full height.
- **Overlay height.** Expanded in **List** view, the overlay shrinks to
  `min(content, 70vh)` and floats over the top of the Timeline pane (content
  beyond 70vh scrolls inside the overlay). **Kanban / Horizon / Archived** are
  full-screen lenses: the overlay is **maximized**, filling the Timeline pane's
  scroll region (it covers it; collapsing restores it). The Composer always stays
  exposed below — the overlay only ever covers the Timeline pane's scroll area,
  never the Composer.
- **Stream (above the Composer).** Newest at the bottom, auto-scrolled. It is
  one `LogEntry[]` (§3.7) interleaving two `kind`s, ordered by time:
  - **Activity log entries** (`ActivityLogEntry`, `kind: "activity"`, §3.7): editable and
    deletable in place.
  - **System log entries** (`SystemLogEntry`, `kind: "system"`, §3.5): Task item
    created / done / archived / deleted + meeting done, rendered from the entry's
    pre-rendered `message` as lines that link to the subject
    (e.g. "✓ Marked 'Buy milk' as Done"). **Read-only** — never edited or deleted.
  - **Layout: flat & chronological (first cut).** A single linear list — no
    threading, no per-section grouping. Each entry is prefixed with its **time of
    day** (`LogEntry.createdAt`, e.g. `14:32`). Deliberately simple for now;
    richer grouping can be added later.
- **Day-scoped.** The Timeline pane shows the current day. Past days are **not**
  browsed in-app; the end-of-day export (§8) writes the day's entries to a Markdown
  file (Obsidian daily-note style) and clears them from JSON (§3.7). The Timeline
  pane's calendar "day" is independent of the `today` **horizon** (§3.3) — different axes.

#### Composer (bottom input)

- A `MarkdownEditor` (§5.5) pinned at the bottom of the **Sub pane** (the Timeline pane here).
- **Send vs newline:** the base key assignment is a **setting** (`enterToSend`;
  Settings screen, §5.1) — either **Enter sends, Shift+Enter inserts a newline**
  (default) or the
  inverse (**Shift+Enter sends, Enter newlines**). The Composer's placeholder hint
  names whichever key sends.
- **Ephemeral newline toggle:** when the setting is *Enter sends*, the Composer
  shows a per-draft **"Enter inserts a newline"** toggle (so a multi-line message
  needs no repeated Shift+Enter); flipping it on makes Shift+Enter send for that
  draft, and **sending resets it back to off.** The toggle is **hidden** under the
  inverse setting — there Enter already inserts newlines, so there is nothing to
  flip.
- The **global quick-capture hotkey** (§6.3 `todaily:focus-capture`) focuses this
  **Composer** — it is now the single capture surface (replacing the old toolbar
  quick-capture input).

#### Capture: notes vs tasks (Markdown task syntax)

A sent message is parsed as a **Markdown outline** at send time — on the
serialized Markdown, not raw keystrokes, because the Lexical editor turns
`- [ ]` into a checklist node.

- **Top-level checkbox lines → Task items.** Each top-level checkbox becomes one
  top-level Task item (a multi-line message creates **N items**), with `title` =
  the line text and `horizon = today`. Such checkbox lines are **not** shown as a
  note bubble — they are consumed; the resulting `item.created` **System log**
  entries appear instead.
- **Checkbox prefix → status** (case-insensitive; no other fuzzy matching —
  `[wait]` does NOT match `waiting` and stays a note):

  | Prefix                     | Status    |
  | -------------------------- | --------- |
  | `[ ]` (empty / whitespace) | `inbox`   |
  | `[inbox]`                  | `inbox`   |
  | `[ongoing]` / `[active]`   | `ongoing` |
  | `[doing]` / `[focus]`      | `doing`   |
  | `[waiting]`                | `waiting` |
  | `[x]` / `[done]`           | `done`    |

  Any other bracket content (e.g. `-[foo]`) is **not** a task — the line stays a
  plain Activity log entry.
- **Nested content under a checkbox:**
  - a nested **checkbox** → a **sub-item** (`parentId`). The single-level rule
    (§3.4) caps depth: anything deeper than one level is **flattened into the
    sub-item's `description`.**
  - nested **non-checkbox** lines → appended to that item's **`notes`** (default).
- **Mixed message.** If a message has top-level checkboxes AND top-level prose
  (prose that is not a child of any checkbox), the prose is posted as **one
  separate `LogEntry`** — so a single message can yield N items *and* one note.
- **No checkbox anywhere → the whole message is a single `LogEntry`** (a plain
  Activity log entry).

### 5.11 Meeting pane (`MeetingPane`) + notes page (`MeetingPage`)

The **Meeting pane**: a right-hand list of the day's Meeting items (§3.8),
alongside the Timeline pane.

- **List (`MeetingPane`).** A "Meetings" header with a `＋` button that opens a
  small **registration popover** (`MeetingComposer`): a textarea, **one meeting
  per line**, leading list markers (`- `, `- [ ] `) stripped; Cmd/Ctrl+Enter or
  the button appends them (`addMeetings`). Each row (`MeetingRow`) shows a leading
  **completion checkbox** (toggles `done`; strikes the title through), the title
  (click → open the notes page), and hover-revealed **rename** (inline edit) and
  **delete** (with `window.confirm`) affordances.
- **Notes page (`MeetingPage`, `#/meeting/:id`).** Renders in the **center
  column** (as the Main pane), Notion-style: a fixed top bar (back button +
  splitter + a small "Meeting notes" label), then a fixed title + a fixed **tags**
  row (chips with hover-delete + an "Add tag…" input, same edit model as a Task
  item's tags), then a scrolling body holding a **borderless** long-form Markdown
  editor (`meeting.notes`, debounced write). The Sub pane is a **Comments pane**:
  a Comment-entry list (each with a time gutter + read-only Markdown +
  hover-delete) over a pinned **Composer** (Enter sends), reusing the Timeline
  pane's Composer. Header / title / tags / Comments pane are fixed; only the notes
  body scrolls.
- **Day-scoped null state.** Because meetings leave the list at end-of-day (their
  notes go to the vault, §6.2), opening a `#/meeting/:id` that no longer exists
  shows a notice ("This meeting is no longer in today's list. Its notes were
  exported to the vault at end of day.") rather than an error.
- **Optimistic + reconciled.** Renderer mutations (`addMeetings` / `updateMeeting`
  / `removeMeeting`) apply optimistically and roll back on store error (§6.3); a
  first completion re-loads the Timeline pane to surface the new `meeting.done`
  System log entry.

### 5.12 Daily notes view

A **full-page document view** that takes over the **Main pane** in **Notes mode**
(Rail toggle, §5.1) — replacing the Todo-mode board — modeled on the Meeting
notes page (§5.5). It edits the day's free-form daily note (§3.9).

- **Full-page, like Meeting notes.** A fixed "Daily notes" header and today's
  date as the page title, over a borderless long-form `MarkdownEditor` (§5.5)
  notes body, with the **Timeline pane + Composer pinned at the bottom** as the
  Sub pane (a fixed-height pane reusing the Todo-mode `TimelinePane`, §5.10 —
  exactly as MeetingPage pins its Comments pane). Switching back to **Todo** on
  the Rail returns to the full Timeline pane, so there is no Back button (the Rail
  toggle is the switcher).
- **Notes body** bound to the day's `notes` (`store.getDailyNotes` /
  `saveDailyNotes`), debounced autosave like a Wiki page; `[[wikilink]]` (§6.7)
  works inside it.
- The Composer is present in both modes (Todo's `TimelinePane` and Notes'
  `DailyNotesPage` both host it), so the global focus-capture hotkey (§6.3) keeps
  focusing it without changing mode. The **Meeting pane** (`MeetingPane`, §5.11)
  stays present in both modes.
- **Day-scoped.** The note covers the current day; the end-of-day export (§8)
  writes it into the daily Markdown file (lede prose) and clears it (§3.9).

---

## 6. Backend (Electron main, `ipc` mode)

### 6.1 Topology

The **Electron main process** owns persistence and OS integration; the renderer
(React UI, built with `electron-vite`) talks to it through the `window.todaily`
bridge exposed by the preload script (§4.2, §4.4). Data lives in a single local
**JSON file** via Node `fs` — there is no HTTP server and no SQLite.

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
The preload exposes only a typed, whitelisted API — never raw `ipcRenderer`.

### 6.2 Persisted shape — working-set JSON + Markdown file tree

Persistence is a **hybrid** (target model; PLAN-FILE-STORAGE.ja.md is the full
decision record): a small **working-set JSON blob** is the source of truth for
*active* data, and a **Markdown file tree** under a (settings-configurable) root
holds the durable, Obsidian-readable content.

**Working-set JSON** — a single namespaced, versioned blob (the **same shape**
the `local` demo keeps in `localStorage`, §6.4, so the two modes share one
serializer):

```jsonc
// data.json
{
  "items":    [ /* TaskItem — ACTIVE only; archived items are evicted to files */ ],
  "logs":     [ /* LogEntry — current day only (§3.7): Activity log entries AND `kind:"system"`
                   System log milestones, incl. `meeting.done` (PLAN-UNIFIED-LOG.md) */ ],
  "meetings": [ /* Meeting — current day only (§3.8); mirrored to files + cleared at EOD */ ],
  "notes":    ""   /* Daily note — current day only (§3.9): one free-form Markdown
                      document; exported to the daily file + cleared at EOD */
}
```

> **No schema version / migration.** The latest blob shape is the only truth: a
> breaking change means recreating the data, not migrating it. `load` trusts
> whatever it parses (a corrupt file is a hard error); there is no `schema` field
> and no upgrade path. See §3.5 / §3.7 / §3.9, PLAN-UNIFIED-LOG.md, and
> PLAN-DAILY-NOTES.md.

- **One file, whole-blob.** Main loads the blob on start, mutates it in memory,
  and writes it back. Fine for a single-user working set.
- **Atomic, debounced writes:** serialize to a temp file then `rename` over
  `data.json` (crash-safe); debounce bursts of edits.
- **Location:** `app.getPath('userData')/data.json`.
- **`items` holds active items only.** An item's state is derived from where it
  lives: in `items` → active; listed in `archived.md` → archived (§5.9).
- **`logs` / `meetings` / `notes` are day-scoped:** the end-of-day export (§8)
  writes the day's timeline + meeting files + daily note out and clears all
  three; the blob only ever holds the current day.
- **Single-level rule** (§3.4) enforced in the main service layer: reject a
  `parentId` pointing at an item that itself has a non-null `parentId`.
- `comments` live **inline** on each item (`item.comments[]`), each `body` a
  Markdown string (§6.6).

**Markdown file tree** (root configurable via settings; first cut):

```
<root>/
  todo/YYYYMM/<YYYYMMDD> <slug>.md     # one file per item (active + archived):
                                       #   frontmatter (id = source of truth) +
                                       #   description / notes / comments sections
  todo/archived.md                     # index of archived items (link + archivedAt
                                       #   + title); item bodies stay in their files
  meeting/YYYYMM/<YYYYMMDD> <slug>.md  # one file per meeting (§3.8): frontmatter
                                       #   (id) + `## Notes` + `## Comments`.
                                       #   Write-only export, mirrored at end-of-day
  daily/YYYYMM/YYYYMMDD.md             # the day's Timeline pane (end-of-day, §8)
  wiki/<...dirs>/<slug>.md             # one standalone Wiki page (§6.7): plain
                                       #   Markdown when it has no tags/comments
                                       #   (filename is the identity); else a
                                       #   `tags:` frontmatter line + a `## Comments`
                                       #   section. `/` nests (subdir/foo →
                                       #   wiki/subdir/foo.md)
```

- **Write timing:** per-item files are (re)written at **end-of-day** for items
  changed that day (and for `done` items being archived). During the day the JSON
  is the live truth and the files are its mirror — **except** archived items,
  which are evicted from JSON so the file becomes their only store.
- **File placement is stable:** a per-item file stays in its creation-month
  folder whether active or archived, so archiving / restoring never moves a file
  (archive = freshen file + append to `archived.md` + drop from JSON; restore =
  remove the `archived.md` line + parse the file back into `items`).
- **Mostly one-way.** Writing the tree is an export; the one read-back path is
  **archived** items (browse / restore reads `archived.md` + the per-item file).
  General external-edit reconciliation stays a non-goal (§1).
- `wiki/` (standalone Wiki) is **now built** (§6.7): one `wiki/<slug>.md` per
  named page, written on edit (not deferred to end-of-day) since pages are not
  day-scoped.
- `meeting/` is **now built** (§3.8 / §5.11): one `meeting/YYYYMM/<YYYYMMDD>
  <slug>.md` per meeting, pinned to the creation month/day. It is a **write-only
  export** — written **only at end-of-day** (no read-back; meetings are recreated
  fresh each day, never parsed from the tree), via the same `serializeMeeting`
  used for notes (frontmatter `id` + `## Notes` + `## Comments`). Deleting a
  meeting during the day removes it before any file exists; a meeting already
  exported at a prior end-of-day has left `meetings[]` and is no longer reachable,
  so finalized meeting files are never cleaned up (decision: out of scope).

### 6.3 IPC channels

The preload maps each `TodoStore` method to an `ipcRenderer.invoke` channel
(request/response); main also `send`s push events back to the renderer.

**invoke (renderer → main):**

| Channel                | Payload             | Returns            |
| ---------------------- | ------------------- | ------------------ |
| `todaily:list`         | —                   | `TaskItem[]`           |
| `todaily:get`          | `id`                | `TaskItem \| null`     |
| `todaily:create`       | `NewTaskItem`           | `TaskItem`             |
| `todaily:update`       | `id, Partial<TaskItem>` | `TaskItem`             |
| `todaily:remove`       | `id`                | —                  |
| `todaily:reorder`      | `orderedIds`        | —                  |
| `todaily:timeline`     | —                   | `LogEntry[]`       |
| `todaily:log-append`   | `body`              | `LogEntry`         |
| `todaily:log-edit`     | `id, body`          | `LogEntry`         |
| `todaily:log-remove`   | `id`                | —                  |
| `todaily:meetings-list`| —                   | `MeetingItem[]`        |
| `todaily:meeting-get`  | `id`                | `Meeting \| null`  |
| `todaily:meetings-add` | `titles`            | `MeetingItem[]`        |
| `todaily:meeting-update`| `id, Partial<MeetingItem>` | `MeetingItem`       |
| `todaily:meeting-remove`| `id`               | —                  |
| `todaily:daily-notes-get` | —                | `string`           |
| `todaily:daily-notes-save`| `body`           | `string`           |
| `todaily:end-of-day`   | —                   | export summary \| null |
| `todaily:archived-refs`| —                   | `ArchivedRef[]`    |
| `todaily:get-archived` | `id`                | `TaskItem \| null`     |
| `todaily:restore`      | `id`                | `TaskItem`             |
| `todaily:get-settings` | —                   | `AppSettings`      |
| `todaily:set-vault-root`| —                  | `AppSettings`      |
| `todaily:update-settings`| `Partial<AppSettings>` | `AppSettings`  |

> The earlier `todaily:events` (per-item audit read) and `todaily:archive-done`
> (batch archive) channels were **removed** (PLAN-FILE-STORAGE): the full-field
> audit log is gone (§3.5), and archiving happens only at end-of-day (§5.1).

**send (main → renderer):**

| Channel                   | When                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `todaily:focus-capture`   | global hotkey pressed → bring window front, focus the Composer |
| `todaily:store-changed`   | main mutated data itself (end-of-day, restore, future import) → re-sync |
| `todaily:external-change` | only if two-way file sync is added later                      |

- `TaskItem` JSON carries `tags` and `comments` inline.
- `update` appends the appropriate curated system entries (`item.done`,
  `item.archived`) to `logs[]` in the same write — atomic with the blob write (§3.5).
- `todaily:end-of-day` is the single pipeline (§5.10, §8): mirror today's items
  to per-item files, export the day's `logs` (incl. system milestones) **plus the
  daily note (§3.9)** to the daily Markdown file, mirror the day's meetings to
  `meeting/YYYYMM/` files, archive `done` items into the file tree (`archived.md`
  + per-item file), then clear the day's `logs`, `meetings` AND `notes` and push
  `todaily:store-changed`. Main-only (`null` in `local`).
- The `meeting-*` channels are **renderer-driven** (like the `log-*` channels):
  no `store-changed` broadcast — the renderer applies its own optimistic update.
  Only `end-of-day` (which mirrors + clears meetings) broadcasts. `meeting-remove`
  is JSON-only and never touches the file tree (§6.2).
- The `daily-notes-*` channels (§3.9) are likewise **renderer-driven** — the
  notes overlay autosaves on edit with no `store-changed` broadcast; the daily
  note is exported + cleared only by `end-of-day` (which broadcasts, so the
  renderer reloads the now-empty `notes`).
- `todaily:restore` removes an `archived.md` row, parses the per-item file back
  into `items` (landing on `someday`), and pushes `todaily:store-changed`.
- `todaily:set-vault-root` pops a folder picker and persists the choice to
  `settings.json`; the change takes effect on the next launch (first cut).
- `todaily:update-settings` persists a partial patch of the renderer-owned
  settings (e.g. `enterToSend`, §5.10) to `settings.json` and applies
  **immediately** (no relaunch — unlike `vaultRoot`).
- The note-vs-task parse (§5.10) runs in the **renderer** (it owns the Lexical
  editor and the Markdown), mapping a message to `appendLog` and/or `create`
  calls. Main stays pure storage.

### 6.4 `local` demo mode (currently spec'd out)

The static GitHub Pages demo keeps the **same blob** (§6.2) under a namespaced
`localStorage` key instead of a file:

```jsonc
// key: "todaily/v1"
{
  "items":    [ /* TaskItem — ACTIVE only; tags[] and comments[] inline */ ],
  "logs":     [ /* LogEntry — current day only (§3.7): Activity log + System log rows */ ],
  "meetings": [ /* Meeting — current day only (§3.8) */ ]
}
```

- `LocalStore` loads the blob once, mutates in memory, writes back on each
  operation, reusing the shared `domain/` curated-system-entry logic in JS. (The
  Markdown file tree of §6.2 is `ipc`-only — `local` keeps just the JSON blob.)
- A small seed (mirroring [data.ts](../client/mock/data.ts)) populates an empty
  store so the demo isn't blank.
- **Status:** spec'd out for now (§4.3). Because the blob shape is identical to
  `ipc`, reviving the demo is purely additive — re-add `localStore.ts` + the
  static build; no change to the renderer or domain layer.
- Main-only actions (anything touching `fs` — the file-tree mirror, archived
  reads/restore, daily export) are no-ops in `local`; the Activity log CRUD
  (`appendLog` / `editLog` / `removeLog` / `timeline`) works (pure data
  mutation). `end-of-day`'s file writes are no-ops there, but the day's `logs` +
  `meetings` clear (pure mutation) still applies (`archivedRefs` → `[]`,
  `getArchived` → `null`, `restore` rejects).

### 6.5 Build & deploy

- **Tooling:** `electron-vite` (or `electron-forge`) builds the three bundles
  (main / preload / renderer). The renderer keeps Vite HMR (migrated off Bun).
- **Dev:** electron-vite dev with renderer HMR; `TODAILY_STORAGE=ipc`.
- **App build:** package the Electron app; `ipc` mode is the default.
- **Demo (GitHub Pages, when `local` is revived):** a static renderer-only build
  with `import.meta.env.TODAILY_STORAGE="local"`. Hash routing means no
  SPA-rewrite config needed. (A base/`publicPath` for the Pages sub-path may
  still need setting.)
- The old bun server (`server/index.ts`) and `bun run build` ([build.ts](../build.ts))
  are retired together with the `api` mode.

### 6.6 Lexical rich text (implemented)

- `description` and `notes` are **Markdown strings** edited with `MarkdownEditor`
  (Lexical round-trips Markdown, so storage stays plain text — no Lexical JSON).
  On disk they are the `## Description` / `## Notes` sections of each item file
  (legacy `## Detail` / `## Wiki` headers are still read).
- Comments: stored **inline** on each item (`item.comments[]`), each `body` a
  Markdown string.
- The editor is the author's `etude-lexical-markdown`, **vendored** under
  `client/lib/lexical-markdown/` (built on the official `@lexical/*` packages;
  Prism for code highlighting). It is not pulled as an npm dependency — the
  `src/` is copied in so it can be patched in place (see §5.5 and the dir's
  `VENDOR.md`).

### 6.7 Standalone Wiki + `[[wikilink]]` (implemented)

Named long-form pages, distinct from each item's `notes` field: global, not
attached to any task. See PLAN-WIKILINK.ja.md for the decision record.

- **`[[Name]]` syntax** is recognized in **every** Markdown editor (description,
  item-notes, composer, read-only notes). `[[Name|alias]]` is also accepted
  (target = the part before `|`, matching the daily-log export's `[[stem|title]]`
  shape). Clicking a wikilink navigates to `#/wiki/<name>`; a page that doesn't
  exist yet opens empty and is created on first edit (Obsidian-style). No input
  autocomplete in the first cut.
- **View:** structured like the Meeting notes view (§5.11) — a fixed "Wiki"
  header, a fixed page title + tags row, a borderless long-form body (the only
  scrolling pane), and a Slack-style Comments pane pinned at the bottom
  (`WikiPage.tsx`).
- **Model:** `WikiPage { name, body, tags, comments }` (`client/domain/types.ts`).
  `tags` / `comments` reuse the item/meeting shapes. `name` is supplied by the
  caller (route / wikilink), not stored in the file.
- **File format** (`client/domain/wikiMarkdown.ts`, `serializeWiki` / `parseWiki`,
  round-trip): a page with **no tags and no comments is its `body` verbatim — no
  Todaily frontmatter** (pristine and Obsidian-clean; the filename is the identity
  like an Obsidian note, and any frontmatter the user authored lives inside the
  body). When either is non-empty Todaily manages exactly two things: a single
  `tags:` frontmatter line and a trailing `## Comments` section; every other line
  (incl. foreign frontmatter) is carried through unchanged. Documented lossiness:
  a body that itself ends with a `## Comments` heading collides with the managed
  section, and comment ids are minted fresh on parse (not serialized).
- **Persistence:** one file per page under the vault (`vault.wikiPath`), written
  on edit via `TodoService.saveWiki` / read via `getWiki` (`wikiFiles.ts`). The
  renderer holds the authoritative `WikiPage` and sends the whole next page (the
  store has no in-memory page state). A `/` in the name is a **directory separator**
  (Obsidian-style nested pages): `[[subdir/foo]]` → `wiki/subdir/foo.md`,
  `[[foo]]` → `wiki/foo.md`. Each path segment is slugged independently. **No
  `data.json` schema change** — Wiki pages live only as files, are not day-scoped,
  and are never archived. The slug is a lossy filename, so two display-names that
  slug to the same file share storage (accepted limitation — matches how Obsidian
  filenames can't hold those chars). In memory/`local` modes the in-memory store
  keeps pages in a map.
- **Obsidian interop (first-cut decision — see PLAN-WIKILINK.ja.md):** placement
  stays a fixed `wiki/<…>.md` and reading relies on Obsidian resolving `[[Name]]`
  by basename / path-suffix across the vault (so a vault rooted at or above the
  Todaily root still resolves Todaily-authored links). A page with no tags or
  comments stays plain Markdown (no frontmatter) — clean for Obsidian; tags add a
  `tags:` frontmatter line (which Obsidian also understands). **Known asymmetry:** a page
  *created in Obsidian* lands in Obsidian's "new note" folder, not Todaily's
  `wiki/`, so Todaily (which always looks under `wiki/<name>.md`) won't find it;
  symmetric vault-wide resolution + a configurable creation folder are deferred.
- **Rename / delete:** the page title is click-to-edit (Enter / blur commits) and
  a trash button deletes an existing page (with a `window.confirm`), both in the
  fixed title band. Rename moves the file to the new slug and navigates to the new
  `#/wiki/<name>`; a rename onto a name already taken by a *different* page is
  refused (`wiki-rename-conflict`, no clobber). Delete removes the file and
  returns to the board. **Wikilink references elsewhere are left unchanged**
  (dangling, Obsidian-style — there is no vault-wide rewrite); a renamed page's old
  links resolve to an empty page (re-created on edit), a deleted page's to an
  unresolved link.
- **Store seam:** `getWiki(name)` / `saveWiki(page)` / `renameWiki(from, page)` /
  `removeWiki(name)` on `TodoStore` / the bridge / `IpcStore` / `MemoryStore` and
  the `todaily:wiki-get` / `todaily:wiki-save` / `todaily:wiki-rename` /
  `todaily:wiki-remove` IPC channels.
- **Editor integration:** the wikilink node/transformer/plugin live Todaily-side
  in `client/lexical-wikilink/`; the vendored editor only gained generic
  `extraNodes` / `extraTransformers` / `extraPlugins` seams (VENDOR.md local
  change #3), so it ships no wikilink-specific code.
- **Not yet:** a Wiki index (browse) view.

---

## 7. Suggested module layout (target)

```
client/                 # renderer (React UI, unchanged in spirit)
  lib/hqid7.ts          # vendored id generator (UUIDv7 → Base58). newString().
  store/                # persistence abstraction (§4)
    index.ts            #   selectStore(): "ipc" (default) | "local"
    ipcStore.ts         #   IpcStore → window.todaily → main
    localStore.ts       #   LocalStore (demo only; spec'd out)
  domain/ (or shared/)  # types.ts (incl. LogEntry = ActivityLogEntry | SystemLogEntry, MeetingItem),
                        #   selectors.ts, curated system entries (events.ts),
                        #   timeline filter (timeline.ts), message-parse (§5.10),
                        #   itemMarkdown.ts (TaskItem ↔ Markdown serialize/parse),
                        #   meetingMarkdown.ts (Meeting → Markdown, write-only, §3.8),
                        #   status/horizon constants — pure TS shared by renderer + main
  components/           # existing UI incl. MarkdownEditor.tsx (Lexical);
                        #   TimelinePane (timeline + composer, §5.10), Rail +
                        #   BoardOverlay (Slack-style shell, §5.1 / §5.10),
                        #   DailyNotesPage (daily note, §5.12),
                        #   MeetingPane + MeetingPage (meetings, §5.11)
  App.tsx               # talks only to `store`
electron/
  main/
    index.ts            # app lifecycle, window, single-instance lock; resolves
                        #   the vault root + boots service with it
    ipc.ts              # ipcMain.handle → service (incl. archived + settings)
    settings.ts         #   settings.json (vaultRoot + enterToSend); folder picker
                        #   + generic update-settings channel
    store/
      service.ts        #   CRUD, curated system entries, reorder, single-level rule,
                        #   log CRUD + timeline, daily-note get/save (§3.9),
                        #   endOfDay pipeline, archived read/restore
      fileStore.ts      #   JSON working-set (data.json, atomic write — no schema/migration)
      atomicWrite.ts    #   shared crash-safe temp-file + rename writer
      vault.ts          #   file-tree path resolver (todo/ meeting/ daily/ archived.md)
      itemFiles.ts      #   per-item Markdown read/write (serializeItem/parseItem)
      meetingFiles.ts   #   per-meeting Markdown write (writeMeetingFile, §3.8)
      archivedIndex.ts  #   archived.md index: append / read / remove rows
    integrations/       # shortcuts (global hotkey), tray, notifications
    export/dailyLog.ts  # daily note (§3.9) + LogEntry[] + meetings → daily Markdown (end-of-day)
  preload/index.ts      # contextBridge: window.todaily
```

The `client/mock/` folder is retired once `client/domain/` + `client/store/`
exist; `data.ts` becomes the demo seed.

---

## 8. Open / polish (to be refined)

The current prototype is intentionally rough in spots. Known areas to revisit
(the user has "various small dissatisfactions" — fill in here):

- Visual density / spacing of the list row; pill widths.
- **Where / how to add a new item** (no "new" UI yet; `create()` will mint ids
  with `hqid7.newString()`).
- Whether `doing` should be limited to one item.
- Sub-todo reorder & inline add (children aren't sortable yet).
- Comment **editing** (currently append + delete only).
- Empty/zero states, loading states, error handling for `IpcStore`. **Done:** the
  board ("No tasks yet."), the Timeline pane ("No activity yet."), the Composer
  placeholder, an initial loading spinner, and a transient toast on every
  `IpcStore` write failure (with optimistic rollback) all ship (§5.10, §4.4).
- GitHub Pages base path / asset `publicPath`.
- **End-of-day archive (manual, decided — built):** archiving `done` items is a
  **user-triggered action**, not an automatic timer, and is now folded into the
  single `todaily:end-of-day` pipeline (§5.1 / §6.3): it mirrors today's items to
  per-item files, exports the day's log, mirrors the day's meetings to `meeting/`
  files, archives all `done` items into the file tree (`archived.md` row +
  per-item file, stamping `archivedAt`), and clears the day's `logs` + `meetings`.
  The standalone `todaily:archive-done` channel was removed. (Auto/scheduled
  archiving was considered and dropped.)
- **Export to Markdown:** the deliverable is now the live `ipc` Markdown file
  tree itself (§6.2) — per-item `todo/` files, `archived.md`, and the daily
  `daily/` logs are written continuously (end-of-day) for Obsidian / AI agents.
  The old standalone `todaily:export` "Export items to folder" action +
  `obsidian.ts` were **dropped** in favor of this. Reading the tree back is a
  non-goal except the archived restore path (§1).
- **Timeline-pane daily Markdown format (sectioned, refinable):**
  `todaily:end-of-day` (§6.3) writes the day's record to
  `daily/YYYY/MM/DD/YYYYMMDD.md` (Obsidian daily-note style) and then clears that
  day's `logs`, `meetings` **and `notes`** from JSON. The file is **sectioned**: a
  `# YYYY-MM-DD` heading, then — when the **daily note (§3.9)** is non-empty — the
  day's free-form note as **lede prose** (verbatim Markdown, omitted entirely when
  empty), then **`## Created`** (items created today) and
  **`## Completed`** (items marked Done today) — derived from the day's
  `item.created` / `item.done` system entries (§3.5), each an Obsidian
  **`[[stem|title]]`** wikilink to the item's per-item file (aliased so only the
  title shows; resolved by filename across the vault; bare title when the item
  was created-then-deleted same day and has no file), with `_None._` when empty — then **`## Activity`**, the full chronological
  stream (Activity log + System log entries, §5.10 / §3.7), one entry per
  line/block prefixed with its time of day (e.g. `- 14:32 …`). A Created/Done
  milestone therefore appears both in its section and inline in Activity. A
  **`## Meetings`** section (between Completed and Activity) is **now built**
  (§3.8): one `[[stem|title]]` wikilink per meeting attended that day, pointing at
  its mirrored `meeting/YYYYMM/` file. Richer grouping / threading can come later.
- **File-tree storage (target, decided — see PLAN-FILE-STORAGE.ja.md):** move
  from a single `data.json` to the hybrid of §6.2 — a working-set JSON (active
  items + the current day's logs + meetings) plus a Markdown file tree
  (`todo/YYYYMM/<item>.md`, `todo/archived.md`, `daily/YYYYMM/`). Open
  sub-points: the `archived.md` index format (link + `archivedAt` + `title`); the
  per-item file format and comments round-trip; the frontmatter → `TaskItem` parse
  used to restore archived items; and a settings dialog for the tree root.
- **`LogEntry` delete (first cut decided):** `removeLog` is a **physical** delete
  (the entry is dropped from `logs[]`); `LogEntry.deletedAt` stays a reserved
  field so switching to logical delete later is additive (§3.7).
- **Standalone Wiki (built — see §6.7 / PLAN-WIKILINK.ja.md):** named pages
  linked by `[[Name]]` from any editor, each backed by `wiki/<slug>.md`. Page
  rename (click-to-edit title, conflict-refused) and delete are **now built**.
  Open follow-ups: a Wiki index (browse) view, `[[` input autocomplete, and
  slug-collision handling. Each item also keeps its own `wiki` field for
  task-scoped notes.
- **Daily notes (built — see §3.9 / §5.12 / PLAN-DAILY-NOTES.md):** a
  day-scoped, free-form Markdown document (`notes`) edited in a Notes
  mode (Rail toggle, §5.1) as a full-page Main-pane view (the Timeline pane stays
  pinned below, §5.12); exported as lede prose into the daily Markdown
  file and cleared at end-of-day. Open follow-ups: persisting the selected mode
  and multiple/templated notes per day.

> TODO(user): list any remaining specific dissatisfactions so they can be folded
> into the spec before implementation.
```
