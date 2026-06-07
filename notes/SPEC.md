# Todaily — Specification

A keyboard-friendly (eventually), mouse-first personal productivity app that
combines an **activity log** (a Slack-style running timeline) with **TODO
management**. Tasks live on two orthogonal axes — **status** (workflow) and
**horizon** (when) — presented as two interchangeable board views (list /
kanban) plus a full-page detail view. The main window is a Slack-style shell —
an icon rail plus an activity-log base with the TODO board floating over it as a
collapsible overlay; see §5.10. A standalone Wiki is a future
goal — for now long-form notes live in each item's `wiki` field (§3.1).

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

- Single-user, local-first personal task manager **plus an activity log** — a
  Slack-style running timeline that interleaves the user's own notes with system
  "milestone" messages derived from task changes (§3.7, §5.10).
- Ships as an **Electron desktop app**; the renderer talks to the main process
  through a single storage abstraction.
  - **Primary: a JSON file** on disk, owned by the Electron main process
    (`ipc` mode).
  - **Demo (optional, currently spec'd out): `localStorage`**, fully static,
    deployable to GitHub Pages (`local` mode). Cheap to revive because it shares
    the JSON blob shape — see §4.3 / §6.4.
- Mouse-first interaction; full keyboard control added later.
- Native desktop integration (global-hotkey quick-capture, tray, notifications).
- Track **when** things change (full-field audit history).

**Non-goals (for now)**

- Multi-user, accounts, real-time sync, sharing.
- Sync/migration *between* storage modes (each mode owns its own data).
- Two-way reconciliation with externally-edited files; export to Obsidian / AI
  agents is **one-way** for now (§6.2 note, §8).
- A standalone Wiki (named pages, `[[links]]`, files as the source of truth).
  Deferred — long-form notes use each item's `wiki` field (§3.1) for now.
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

Beyond the board, the app keeps a third surface — the **activity log** (§5.10):
a day-scoped, Slack-style timeline that mixes the user's own notes with system
"milestone" messages derived from task changes (§3.5, §3.7).

---

## 3. Domain model

### 3.1 `Item`

| Field        | Type                                   | Notes                                                        |
| ------------ | -------------------------------------- | ------------------------------------------------------------ |
| `id`         | string (hqid7)                         | Generated client-side via `client/lib/hqid7.ts` `newString()` — UUIDv7 as a 23-char sortable Base58 string. |
| `title`      | string                                 | Required, non-empty.                                         |
| `detail`     | string (Markdown)                      | Free-form; holds "done when" / acceptance criteria, etc. Edited via a **Lexical** (markdown) editor — see §5.5. |
| `wiki`       | string (Markdown)                      | Long-form notes. Lexical (markdown) editor.                  |
| `comments`   | `Comment[]`                            | Threaded notes; each body is Markdown (Lexical). See §3.6.   |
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

`wiki` and `comments` are **separate** from `detail`. All three are edited with
the same Lexical Markdown editor (§5.5); persistence in §6.6.

### 3.6 `Comment`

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

- `now` ("まさにいまやってる") is a **status value**, not a max-1 focus flag.
  Multiple items MAY be `now`. (This is a deliberate change from an earlier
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

### 3.4 Sub-todos (single level)

- An item MAY have children via `parentId`.
- **Exactly one level**: a child MUST NOT itself have children. The store SHALL
  reject (or ignore) attempts to parent an item to a child.
- A child whose parent is filtered out of the current view is surfaced as a
  top-level row (orphan fallback) — see `listTree` in
  [selectors.ts](../client/mock/selectors.ts).
- "Break a sub-list out" (promote a child to its own top-level item) =
  set `parentId = null`. (Not yet wired in the prototype.)

### 3.5 `ItemEvent` — full-field audit log

Every change to an item is recorded.

| Field      | Type                | Notes                                                |
| ---------- | ------------------- | ---------------------------------------------------- |
| `id`       | number/string       | Auto / monotonic.                                    |
| `itemId`   | string              | FK to item.                                          |
| `field`    | string              | `created`, `deleted`, or a field name (see below).   |
| `oldValue` | string \| null      | Serialized previous value (null for `created`).      |
| `newValue` | string \| null      | Serialized new value (null for `deleted`).           |
| `at`       | ISO 8601 string     | When it happened.                                    |

- **Scope: all fields.** On `update`, the store diffs old vs new and emits one
  event **per changed field**: `title`, `detail`, `status`, `horizon`,
  `starred`, `size`, `parentId`.
- Tags emit granular events: `tag_added` / `tag_removed` (one per tag).
- `created` is emitted on insert; `deleted` on delete.
- Archiving / restoring is captured by the normal `horizon` event
  (`today → archived` / `archived → today`); `archivedAt` is a derived stamp and
  is **not** separately logged.
- Diffing+writing MUST be atomic with the item write (one SQL transaction in the
  API store; one synchronous block in the localStorage store).
- **Timeline surface (curated).** The activity log (§5.10) renders only a curated
  subset of events as "system messages": `created`, `status → done`,
  `horizon → archived`, and `deleted`. The full per-field log is still recorded
  for audit (`events(itemId)`) — it is just not all shown in the timeline.

### 3.7 `LogEntry` — activity-log note

A user-authored entry in the activity-log timeline (§5.10). Distinct from
`ItemEvent` (system, immutable) and from per-item `Comment` (§3.6, scoped to one
item): a `LogEntry` is a free, global, **editable** note.

| Field       | Type             | Notes                                        |
| ----------- | ---------------- | -------------------------------------------- |
| `id`        | string (hqid7)   | `newString()`.                               |
| `body`      | string (Markdown)| Lexical-edited.                              |
| `createdAt` | ISO 8601 string  |                                              |
| `editedAt`  | ISO 8601 \| null | Set when edited; `null` if never edited.     |
| `deletedAt` | ISO 8601 \| null | Reserved (logical vs physical delete — §8).  |

- User entries MAY be edited and deleted; **system messages (from `ItemEvent`)
  MAY NOT.**
- The timeline is **day-scoped** (§5.10). On the end-of-day export (§8), that
  day's `LogEntry`s are written to a Markdown file and then **removed from the
  JSON blob** — the file becomes their store. `items` / `events` are unaffected.

---

## 4. Persistence abstraction

The single most important architectural piece: **one interface, two
implementations**, selected at build time.

### 4.1 `TodoStore` interface (client-facing)

```ts
export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  events(itemId: string): Promise<ItemEvent[]>;

  // Writes — each write also records the appropriate ItemEvent(s).
  create(input: NewItem): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item>;
  remove(id: string): Promise<void>;

  // Reorder top-level siblings (or children of one parent).
  reorder(orderedIds: string[]): Promise<void>;

  // Activity log (§3.7, §5.10).
  timeline(): Promise<TimelineEntry[]>; // merged logs + curated events, time-ordered
  appendLog(body: string): Promise<LogEntry>;
  editLog(id: string, body: string): Promise<LogEntry>;
  removeLog(id: string): Promise<void>;
}
```

- All methods are `async` so every backend shares one calling convention (the
  `ipc` store is genuinely async — it round-trips to the Electron main process;
  the localStorage store resolves immediately).
- `update` takes a partial patch; the store computes the diff for events.
- `NewItem` = `Item` minus server-assigned fields (`id`, `createdAt`,
  `updatedAt`, `sortOrder` may be assigned by the store).
- `timeline()` returns a time-ordered union of `LogEntry`s and the **curated**
  subset of `ItemEvent`s (§3.5); a `TimelineEntry` is tagged (`kind: "log" |
  "event"`) so the UI renders user notes vs system messages differently. The full
  per-item audit log stays available via `events(itemId)`.

### 4.2 Implementations

```
client/store/
  index.ts        // selectStore(): TodoStore  — picks impl from build flag
  types.ts        // Item, ItemEvent, LogEntry, TimelineEntry, NewItem, TodoStore
  ipcStore.ts     // IpcStore   → window.todaily → Electron main → JSON file
  localStore.ts   // LocalStore → window.localStorage (demo only; spec'd out)
```

- **`IpcStore`** translates each method into a `window.todaily.*` call exposed by
  the preload bridge, which `ipcRenderer.invoke`s the Electron main process
  (§6.3). Main owns persistence, diffing, events, and atomic writes.
- **`LocalStore`** keeps the whole dataset in a namespaced localStorage key,
  reuses the shared `domain/` diff/event-append logic in JS, and persists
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

The old top `Toolbar` is gone. Its responsibilities now split between a thin
left **icon rail** (`Rail`) and the **board overlay header** (`BoardOverlay`);
the shell itself is described in §5.10.

- **Icon rail (`Rail`)** — a thin column (~56px), always present (loading,
  detail, and board states alike). App mark on top (`title="Todaily"`, click →
  `#/`, home); **End of day** on the bottom (§5.10 / §8) — it exports the day's
  activity log to a daily-note Markdown file (`todaily:end-of-day`), clears that
  day's `logs`, and archives all `done` items (`todaily:archive-done`) in one
  step (`ipc`-only; a no-op notice in the `local` demo). Icon + tooltip only, no
  text labels; the icons are placeholders.
- **Overlay header (`BoardOverlay`, expanded only)** — **horizon tabs** (Today /
  Week / Someday) + an all-horizons **Horizon** button; **List/Kanban** toggle;
  **★ starred-only** filter; and the **Archived toggle** (an archive-box icon, a
  selection peer of the horizon tabs, **not** a 4th tab — Archived is read-only,
  list-only, no kanban). The horizon tabs and List/Kanban toggle are
  dimmed/disabled on the all-horizons board and while Archived is active.
- Task **capture** is not here: it lives in the activity-log composer (§5.10).

### 5.2 List view

Row anatomy, left → right:

```
[grip] [chevron] [star] [checkbox] [status pill]  title …  [Nd waiting] [tags] [size] [horizon] [age] [open ↗]
```

- **grip** (lucide `GripVertical`): drag handle, top-level rows only.
- **chevron**: expand/collapse; present when the item has detail or children.
  Expanding shows the `detail` text inline **and** the sub-todos. Collapsed by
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
- Shows & edits: star, title, **Status** pill, **Horizon** selector, **Size**
  pill, **Tags** (add via Enter, remove via ×), **Details**, and **Sub-todos**
  (each navigable, with its own status pill).
- **Details, Wiki, Comments all use a real Lexical editor.** The author's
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
  still pass a `key` (item id + field) so navigating between items remounts
  cleanly. The comment composer remounts (bumped key) to clear after posting.
- The vendored editor was extended locally with an `editable` prop for
  read-only rendering (comments, the Archived view).
- Comments: read-only `MarkdownEditor` per comment + a composer; add & delete.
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

Reached via the Archived toggle in the toolbar (§5.1), not the horizon tabs.

- **List only.** No kanban (status is frozen, so columns are meaningless). The
  horizon tabs and List/Kanban toggle are disabled while active.
- **Read-only rows.** No inline rename, no status/size/horizon pills, no drag
  reorder. Ordered by `archivedAt`, newest first.
- **Detail is reachable but read-only.** The `open ↗` affordance still navigates
  to `#/item/:id`; the detail page renders read-only (view title / details /
  wiki / comments / sub-todos, no editing) so the user can review an archived
  item's notes without un-archiving it.
- **Restore** is the one mutation available: a control per row (and on the
  read-only detail page) returns the item to the active board as `status = inbox`,
  `horizon = today`, `archivedAt = null` (§3.3). Once restored it is fully
  editable again.

### 5.10 Activity log (Slack-style timeline)

The main window is a **Slack-style two-column shell**: a thin left **icon rail**
(`Rail`, §5.1) and a **main column**. The activity log is the always-present
base of the main column (full height); the TODO board (§5.1–§5.4) is a
**collapsible overlay** (`BoardOverlay`) that floats down from the top *over* the
log (z-index, not layout flow), so collapsing it reveals the log fully
underneath and the log's scroll position is never disturbed by open/close. The
detail page (§5.5) renders **in the main column** (the rail stays), on the
existing `#/item/:id` route.

- **Collapsible TODO overlay.** Collapsed, it shows only a one-line handle —
  `▼ {Horizon} ({done}/{all})`, scoped to the currently selected horizon (or
  `Archived (N)` for the Archived lens) — so the log gets full height.
- **Overlay height.** Expanded in **List** view, the overlay shrinks to
  `min(content, 70vh)` and floats over the top of the log (content beyond 70vh
  scrolls inside the overlay). **Kanban / Horizon / Archived** are full-screen
  lenses: the overlay is **maximized**, filling the log scroll region (it covers
  the log; collapsing restores it). The composer always stays exposed below — the
  overlay only ever covers the log's scroll area, never the composer.
- **Timeline (above the composer).** Newest at the bottom, auto-scrolled. It
  interleaves two kinds of entries, ordered by time:
  - **User notes** (`LogEntry`, §3.7): editable and deletable in place.
  - **System messages** (curated `ItemEvent`, §3.5): created / done / archived /
    deleted, rendered as human-readable lines that link to the item
    (e.g. "✓ Marked 'Buy milk' as Done"). **Read-only** — never edited or deleted.
  - **Layout: flat & chronological (first cut).** A single linear list — no
    threading, no per-section grouping. Each entry is prefixed with its **time of
    day** (`LogEntry.createdAt` / `ItemEvent.at`, e.g. `14:32`). Deliberately
    simple for now; richer grouping can be added later.
- **Day-scoped.** The timeline shows the current day. Past days are **not**
  browsed in-app; the end-of-day export (§8) writes the day's notes to a Markdown
  file (Obsidian daily-note style) and clears them from JSON (§3.7). The log's
  calendar "day" is independent of the `today` **horizon** (§3.3) — different axes.

#### Composer (bottom input)

- A `MarkdownEditor` (§5.5) pinned at the bottom of the log pane.
- **Send vs newline:** **Enter sends, Shift+Enter inserts a newline** by default.
  A toggle inverts this (Shift+Enter sends, Enter newlines); **sending resets the
  toggle back to off.**
- The **global quick-capture hotkey** (§6.3 `todaily:focus-capture`) focuses this
  composer — it is now the single capture surface (replacing the toolbar
  quick-capture input).

#### Capture: notes vs tasks (Markdown task syntax)

A sent message is parsed as a **Markdown outline** at send time — on the
serialized Markdown, not raw keystrokes, because the Lexical editor turns
`- [ ]` into a checklist node.

- **Top-level checkbox lines → TODO items.** Each top-level checkbox becomes one
  top-level item (a multi-line message creates **N items**), with `title` = the
  line text and `horizon = today`. Such checkbox lines are **not** shown as a note
  bubble — they are consumed; the resulting `created` system messages appear
  instead.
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
  plain note.
- **Nested content under a checkbox:**
  - a nested **checkbox** → a **sub-item** (`parentId`). The single-level rule
    (§3.4) caps depth: anything deeper than one level is **flattened into the
    sub-item's `detail`.**
  - nested **non-checkbox** lines → appended to that item's **`wiki`** (default).
- **Mixed message.** If a message has top-level checkboxes AND top-level prose
  (prose that is not a child of any checkbox), the prose is posted as **one
  separate `LogEntry`** — so a single message can yield N items *and* one note.
- **No checkbox anywhere → the whole message is a single `LogEntry`** (a plain
  note).

---

## 6. Backend (Electron main, `ipc` mode)

### 6.1 Topology

The **Electron main process** owns persistence and OS integration; the renderer
(React UI, built with `electron-vite`) talks to it through the `window.todaily`
bridge exposed by the preload script (§4.2, §4.4). Data lives in a single local
**JSON file** via Node `fs` — there is no HTTP server and no SQLite.

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
The preload exposes only a typed, whitelisted API — never raw `ipcRenderer`.

### 6.2 Persisted shape (JSON)

A single namespaced, versioned blob — the **same shape** the `local` demo keeps
in `localStorage` (§6.4), so the two modes share one serializer.

```jsonc
// data.json
{
  "schema": 2,
  "items":  [ /* Item — tags[] and comments[] inline */ ],
  "events": [ /* ItemEvent */ ],
  "logs":   [ /* LogEntry — activity-log user notes (§3.7) */ ]
}
```

- **One file, whole-blob.** Main loads the blob on start, mutates it in memory,
  and writes it back. Fine for a single-user dataset.
- **Atomic, debounced writes:** serialize to a temp file then `rename` over
  `data.json` (crash-safe); debounce bursts of edits.
- **Location:** `app.getPath('userData')/data.json` (a user-configurable path MAY
  be added later).
- **Single-level rule** (§3.4) enforced in the main service layer: reject a
  `parentId` pointing at an item that itself has a non-null `parentId`.
- `comments` live **inline** on each item (`item.comments[]`), each `body` a
  Markdown string (§6.6).
- **`logs`** holds the activity-log user notes (§3.7). They are day-scoped: the
  end-of-day export (§8) writes the day's notes to a Markdown file and removes
  them from `logs`; `items` / `events` persist as usual.
- **Export (one-way):** a manual action renders the items out as Markdown / JSON
  for Obsidian / AI agents (§8). Reading those files back to reconcile internal
  state is a non-goal for now (§1).

### 6.3 IPC channels

The preload maps each `TodoStore` method to an `ipcRenderer.invoke` channel
(request/response); main also `send`s push events back to the renderer.

**invoke (renderer → main):**

| Channel                | Payload             | Returns            |
| ---------------------- | ------------------- | ------------------ |
| `todaily:list`         | —                   | `Item[]`           |
| `todaily:get`          | `id`                | `Item \| null`     |
| `todaily:create`       | `NewItem`           | `Item`             |
| `todaily:update`       | `id, Partial<Item>` | `Item`             |
| `todaily:remove`       | `id`                | —                  |
| `todaily:reorder`      | `orderedIds`        | —                  |
| `todaily:events`       | `itemId`            | `ItemEvent[]`      |
| `todaily:timeline`     | —                   | `TimelineEntry[]`  |
| `todaily:log-append`   | `body`              | `LogEntry`         |
| `todaily:log-edit`     | `id, body`          | `LogEntry`         |
| `todaily:log-remove`   | `id`                | —                  |
| `todaily:archive-done` | —                   | `Item[]` (updated) |
| `todaily:export`       | —                   | export summary     |
| `todaily:end-of-day`   | —                   | export summary     |

**send (main → renderer):**

| Channel                   | When                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `todaily:focus-capture`   | global hotkey pressed → bring window front, focus quick input |
| `todaily:store-changed`   | main mutated data itself (archive-done, future import) → re-sync |
| `todaily:external-change` | only if two-way file sync is added later                      |

- `Item` JSON carries `tags` and `comments` inline.
- `update` / `archive-done` diff old vs new and append the `ItemEvent`(s) in the
  same write — atomic with the blob write (§3.5).
- `todaily:end-of-day` exports the current day's `logs` to a Markdown file
  (§5.10, §8), then removes them from the blob and pushes `todaily:store-changed`.
  Main-only (a no-op in `local`); the daily-file format is open (§8).
- The note-vs-task parse (§5.10) runs in the **renderer** (it owns the Lexical
  editor and the Markdown), mapping a message to `appendLog` and/or `create`
  calls. Main stays pure storage.

### 6.4 `local` demo mode (currently spec'd out)

The static GitHub Pages demo keeps the **same blob** (§6.2) under a namespaced
`localStorage` key instead of a file:

```jsonc
// key: "todaily/v1"
{
  "schema": 2,
  "items":  [ /* Item — tags[] and comments[] inline */ ],
  "events": [ /* ItemEvent */ ],
  "logs":   [ /* LogEntry (§3.7) */ ]
}
```

- `LocalStore` loads the blob once, mutates in memory, writes back on each
  operation, reusing the shared `domain/` diff→events logic in JS.
- A small seed (mirroring [data.ts](../client/mock/data.ts)) populates an empty
  store so the demo isn't blank.
- **Status:** spec'd out for now (§4.3). Because the blob shape is identical to
  `ipc`, reviving the demo is purely additive — re-add `localStore.ts` + the
  static build; no change to the renderer or domain layer.
- Main-only actions (`export` and anything touching `fs`) are no-ops in `local`;
  `archive-done` and the activity-log CRUD (`appendLog` / `editLog` / `removeLog`
  / `timeline`) work (pure data mutation). `end-of-day`'s Markdown file write is a
  no-op there (the log clear, being pure mutation, still applies).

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

- `detail` and `wiki` are **Markdown strings** edited with `MarkdownEditor`
  (Lexical round-trips Markdown, so storage stays plain text — no Lexical JSON).
- Comments: stored **inline** on each item (`item.comments[]`), each `body` a
  Markdown string.
- The editor is the author's `etude-lexical-markdown`, **vendored** under
  `client/lib/lexical-markdown/` (built on the official `@lexical/*` packages;
  Prism for code highlighting). It is not pulled as an npm dependency — the
  `src/` is copied in so it can be patched in place (see §5.5 and the dir's
  `VENDOR.md`).

---

## 7. Suggested module layout (target)

```
client/                 # renderer (React UI, unchanged in spirit)
  lib/hqid7.ts          # vendored id generator (UUIDv7 → Base58). newString().
  store/                # persistence abstraction (§4)
    index.ts            #   selectStore(): "ipc" (default) | "local"
    ipcStore.ts         #   IpcStore → window.todaily → main
    localStore.ts       #   LocalStore (demo only; spec'd out)
  domain/ (or shared/)  # types.ts (incl. LogEntry, TimelineEntry), selectors.ts,
                        #   diff→events, timeline merge, message-parse (§5.10),
                        #   status/horizon constants — pure TS shared by renderer + main
  components/           # existing UI incl. MarkdownEditor.tsx (Lexical);
                        #   ActivityLog (timeline + composer, §5.10), Rail +
                        #   BoardOverlay (Slack-style shell, §5.1 / §5.10)
  App.tsx               # talks only to `store`
electron/
  main/
    index.ts            # app lifecycle, window, single-instance lock
    ipc.ts              # ipcMain.handle → service
    store/
      service.ts        #   CRUD, diff→events, reorder, single-level rule,
                        #   archiveDone, log CRUD + timeline, endOfDay
      fileStore.ts      #   JSON persistence (data.json, atomic write)
    integrations/       # shortcuts (global hotkey), tray, notifications
    export/obsidian.ts  # Item[] → Markdown/JSON (manual, one-way)
    export/dailyLog.ts  # LogEntry[] + curated events → daily Markdown (end-of-day)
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
- Whether `now` should be limited to one item.
- Sub-todo reorder & inline add (children aren't sortable yet).
- Comment **editing** (currently append + delete only).
- Empty/zero states, loading states, error handling for `IpcStore`. **Done:** the
  board ("No tasks yet."), the timeline ("No activity yet."), the composer
  placeholder, an initial loading spinner, and a transient toast on every
  `IpcStore` write failure (with optimistic rollback) all ship (§5.10, §4.4).
- GitHub Pages base path / asset `publicPath`.
- **End-of-day archive (manual, decided — built):** archiving `done` items is a
  **user-triggered action**, not an automatic timer. The toolbar's **End of day**
  button (§5.1) invokes `todaily:end-of-day` (export the day's log + clear it),
  then `todaily:archive-done` (§6.3), which moves all `done` items to `archived`
  via the normal horizon change (§3.3) and stamps `archivedAt`. (Auto/scheduled
  archiving was considered and dropped.)
- **Export (manual, one-way):** a toolbar action invokes `todaily:export` to
  write the current items out as Markdown / JSON for Obsidian / AI agents
  (main-only; a no-op in `local`). Reading those files back is a non-goal (§1).
- **Activity-log daily Markdown format (first cut decided, refinable):**
  `todaily:end-of-day` (§6.3) writes the day's `LogEntry`s + curated milestone
  events (§5.10, §3.7) to a Markdown file (Obsidian daily-note style) and then
  clears them from JSON. **First cut: a flat, chronological list — one entry per
  line/block, each prefixed with its time of day** (e.g. `- 14:32 …`). Richer
  grouping / threading can come later.
- **`LogEntry` delete (first cut decided):** `removeLog` is a **physical** delete
  (the entry is dropped from `logs[]`); `LogEntry.deletedAt` stays a reserved
  field so switching to logical delete later is additive (§3.7).
- **Standalone Wiki (deferred):** named pages with `[[links]]` and files as the
  source of truth (which would require two-way sync — currently a non-goal, §1).
  For now long-form notes use each item's `wiki` field.

> TODO(user): list any remaining specific dissatisfactions so they can be folded
> into the spec before implementation.
```
