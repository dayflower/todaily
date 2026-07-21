# Todaily — Specification

Todaily is a single-user, local-first personal task manager with a built-in **Timeline** — a Slack-style running stream of the day's activity. It ships as an Electron desktop app: a React renderer talks to the Electron main process, which persists to a JSON file plus an Obsidian-readable Markdown file tree.

This document records the **model and the invariants** behind the app — the design intent that the code alone doesn't make obvious. For exhaustive field lists, method signatures, and UI details the code is the source of truth; this spec points at it and explains only the non-obvious *why*. The shared vocabulary (the canonical word for each pane, entity, and entry) lives in [GLOSSARY.md](GLOSSARY.md); this spec uses those terms.

Sources of truth referenced throughout:

- Domain types & enums — [client/domain/types.ts](../client/domain/types.ts)
- Storage interface — [client/store/types.ts](../client/store/types.ts)
- IPC channels — [electron/main/ipc.ts](../electron/main/ipc.ts) / [electron/preload/index.ts](../electron/preload/index.ts)
- Module layout & commands — [AGENTS.md](../AGENTS.md)

Code comments reference sections here as `SPEC#anchor` (e.g. `SPEC#persistence`), matching the headings below.

---

## Concept

Two ideas define Todaily.

**1. Two orthogonal axes.** Every Todo item lives at the intersection of:

- **Status** — workflow state: `Inbox → Ongoing → Doing → Waiting → Done`.
- **Horizon** — when the user intends to act: `Today / Week / Someday`, plus `Cold` (an ordinary active horizon kept off the tabs — see below) and the terminal `Archived`.

The two are independent: a `doing` item can be in any horizon. The board shows one horizon at a time, with status shown within it. (Enum values and labels: `types.ts`.)

**2. The board and the Timeline are two surfaces, not one.** The board manages tasks; the **Timeline** is a separate, day-scoped stream recording what happened today. They share data (task milestones surface as Timeline entries) but answer different questions — "what should I do?" vs "what did I do?".

The **List** and **Kanban** views are two lenses over the same task data: List groups within one horizon (status as an inline pill); Kanban splits one horizon into status columns. Neither is primary.

---

## Layout

The window is three columns; the center column stacks a **Main pane** over a **Sub pane**:

```
┌──────┬────────────────────────────┬───────────┐
│      │  Main pane                 │  Daily    │
│      │  (board / Todo detail /    │  tasks    │
│ Rail │   daily notes / Wiki page /│   pane    │
│      │   Daily task detail / Tags)│           │
│      ├────────────────────────────┤  (day's   │
│      │  Sub pane                  │  daily    │
│      │  Timeline OR Comments      │   tasks)  │
│      │  ── Composer (pinned) ──   │           │
└──────┴────────────────────────────┴───────────┘
```

- **Rail** — thin left nav: home, the Main-mode toggle (Todo / Notes / Wiki / Tags), Settings, Start day / End of day. Main mode is derived from the hash (`#/` / `#/notes` / `#/wiki` / `#/tags`), so switching modes is a real history step; it is not persisted across launches (a bare hash defaults to Todo).
- **Main pane** — swappable: the TODO board, a Todo item detail page, the daily-notes document, a Wiki page, a Daily task detail page, or the Tags index. In Todo mode the board is a **collapsible overlay** floating over the Sub pane (z-index, not layout flow), so collapsing it never disturbs the Timeline's scroll position.
- **Sub pane** — the Timeline (Todo / daily-notes modes) or a Comments pane (detail pages). The **Composer** is pinned at its bottom in both.
- **Daily tasks pane** — the day's Daily tasks, present in every mode.

Detail pages render in the center column via hash routes (`#/item/:id`, `#/wiki/:name`, `#/daily-task/:id`, `#/tag/:name`); the Rail stays. The hash is the **single source of truth for the whole navigable location** — not just the detail overlays but also the Main mode (`#/notes` / `#/wiki` / `#/tags`) and the Settings overlay (`#/settings`) — so browser back/forward walks the entire model. Back/forward traversal is driven by the native `window.history` (the ‹ / › titlebar chevrons and `⌘[` / `⌘]`, so OS/Electron gestures agree). Whether a back/forward entry *exists* (the button-enabled state) is answered by the Electron main process from the `webContents` session history — pushed to the renderer as a `HistoryState` on every navigation (`todaily:history-state`) — since the browser has no API to query the forward stack, and the main process's answer survives a renderer reload. On macOS `⌘[` / `⌘]` are claimed by a History menu (the OS reserves them before the web contents sees them); the menu drives the same `webContents.navigationHistory`. Board-local lenses (horizon tab, List/Kanban, filters, Cold/Archived) are *not* history entries — they are in-board tweaks, matching the `⌃[`/`⌃]` horizon nav that deliberately stays distinct from history. Hash routing is deliberate — the static demo build needs no server rewrites. Pane sizes are user-draggable; the controls are UI detail (the components are the truth).

---

## Model

The entities are `TodoItem`, `DailyTask`, `WikiPage`, the log entries (`ActivityLogEntry | SystemLogEntry`), and the shared `CommentEntry`. Full field lists live in [types.ts](../client/domain/types.ts); only the non-obvious semantics are spec'd here.

### Status and horizon

- `doing` is a **status value, not a focus flag** — any number of items may be `doing` at once. (A "single in-progress" constraint could be layered on later but is deliberately absent.)
- The row checkbox is a shortcut: checking sets `done`, unchecking restores `inbox`. The status pill can set any value, including `done`. This redundancy is intentional.
- `dropped` is the **"decided not to do" terminal twin of `done`** — work that has left the active flow without being completed. It behaves like `done` where *terminal-ness* matters (archived at End of day, struck-through title, counts as finished for a horizon's occupancy dot, hidden by "hide finished", and sunk by "sort finished to bottom" — which bands rows open → done → dropped) but is kept apart where *accomplishment* matters: it never feeds the "done today" counts/streaks, it stamps its own `droppedAt` (not `completedAt`), and it shows a muted slate pill rather than the celebratory emerald. The row checkbox is **disabled** while `dropped` (checking is a done-only shortcut); the status is set or cleared only via the status pill.
- `cold` is an **ordinary active horizon for data purposes** — its items live in `items`, archive at End of day when done, and show in tag search, exactly like Today / Week / Someday. The place for "a task I thought of but want out of sight for now" — neither done (Archived) nor in the visible Someday rotation. It differs in *how it is reached and presented*: it is **not a tab**, but a selection peer of Archived, picked via its own icon button (a fridge) in the board header, and — like Archived — it renders as a **full-screen, restore-only list** (`ColdView`), not List / Kanban. Restore is the one in-view action: it moves the item back to the visible board (Someday), which for Cold is simply a horizon change (the item was never evicted, unlike Archived). The per-item horizon picker offers `cold` (so an item can be sent there), but the Today/Week/Someday tabs and the all-horizons board deliberately omit it.
- The board's lens is a **single mutually-exclusive selection**: Today / Week / Someday (tabs), the all-horizons board, Cold, and Archived. Selecting Cold or Archived is **radio, not toggle** — re-clicking the active one is a no-op; you leave only by picking another selection. (There is no "click Archived again to return to the previous horizon" anymore.)
- The **all-horizons board** carries an optional **status filter** — narrow it to one status (e.g. "everything I'm `waiting` on") across every tabbed horizon at once. Because status is an axis *orthogonal* to horizon, this is a cross-horizon **slice**, not a horizon selection — so it lives as a board-local filter here, not as another peer in the radio above. It is offered only on this board: the List / Kanban lenses already surface status per row / column, and (like the all-horizons board itself) it excludes Cold / Archived. Renderer-only state, not persisted.
- `archived` is a **terminal, mutually-exclusive horizon** — not a tab and not a separate axis. An item is in exactly one of Today / Week / Someday / Cold / Archived, so it has no active horizon to remember while archived. Archiving reuses the ordinary horizon-change path; it stamps `archivedAt`. Restoring clears `archivedAt` and returns the item to `inbox` / `today` — the pre-archive horizon is intentionally **not** preserved. While archived, the item is read-only (status / size / tags freeze). Where archived items physically live: see [Persistence](#persistence).

### Due

A Todo item carries an optional **free-text** `due` (e.g. `next Fri`, `end of the month`, `6/20`) — a glanceable label, not a structured date. It deliberately **drives nothing**: no sorting, no overdue colouring, no notifications, no parsing or time-zone handling. It is a different axis from `horizon`: horizon is *when the user intends to act* (their own buckets), `due` is *when something is externally needed*, so a Someday item can still have a hard due. Stored verbatim; a blank value normalises to `null` and renders nothing. It shows as a quiet pill on the List row and Kanban card and is edited in place on the item's detail page (read-only items show it without the editor, like the other fields).

### Urgency & importance

A Todo item carries two optional, independent **2-state** flags — `urgent` and `important` — the axes of an Eisenhower matrix, each defaulting to `false` (unset). They are **display-only**: like `due`, they drive nothing (no sorting, filtering, or board lens) and exist purely as glanceable row indicators. They are distinct from both `starred` (a separate "pinned" mark, deliberately not reused) and `horizon` (intent/time scoping). On rows they render as a lime flag (important) and an amber bolt (urgent), in that reading order, right of the size pill: a set axis always shows, an unset one stays hidden and is revealed as a faint grey only on row hover — the hidden icon still reserves its width, so revealing it never shifts the row (mirrors the hover-revealed row actions elsewhere). The detail page shows both as always-visible toggles. No System log milestone is emitted on toggle (unlike `starred`).

### Sub-todos

An item may have children via `parentId`, but **exactly one level** — a child must not itself have children. The rule is enforced in the main service (reject parenting onto an item that already has a parent). Capture flattens anything deeper into the sub-item's `description` (see [Capture](#capture)). A child whose parent is filtered out of the current view surfaces as a top-level row (orphan fallback — `selectors.ts`). The one exception is the **hide-done** filter: a done parent takes its whole subtree off the board, so a still-open child is hidden rather than orphaned (otherwise finishing a project would scatter its leftovers).

### Day-scoped vs durable

**The central data invariant.** Two classes of data with different lifetimes:

- **Durable** — `items` (active) and Wiki pages. Persist indefinitely.
- **Day-scoped** — the Timeline `logs`, the day's `dailyTasks`, and the daily `notes`. They hold **only the current day**. The [End of day](#end-of-day) pipeline exports them to Markdown files and clears them from the working set; past days are not browsed in-app.

The Timeline's calendar "day" is independent of the `today` **horizon** — different axes (a clock day vs an intent bucket).

Comment entries (append / edit / delete, with one-level reply threads) share one `CommentEntry` shape across items, daily tasks, wiki pages, and activity-log entries.

**Per-entity log (`logs[]`).** Each Todo item / Daily task / Wiki page carries one ordered `logs[]` — its Comments pane's backing list — holding human `CommentEntry`s interleaved with read-only `ItemSystemEntry` milestones (`CommentEntry | ItemSystemEntry`, discriminated by `kind`; the entity-side twin of the Timeline's `logs[]`). A curated mutation **dual-writes**: the full `SystemLogEntry` lands in the day-scoped Timeline (the machine-filterable, clickable record), and a lighter twin lands on the subject's own durable `logs[]` as history that survives the day. The two have different lifetimes — the Timeline copy is day-scoped, the entity copy is durable for a Todo item / Wiki page (it persists in that entity's file). A Daily task is itself day-scoped, so its copy is not durable in a per-task file — it survives only as the inline `logs` of the day's daily-log section. The entity copy is **lossy on disk** (see [Persistence](#persistence)): only its `message` round-trips. Tag-set changes are milestones too (`item.tags` / `daily-task.tags` / `wiki.tags`); a pure reorder is not. Starring / unstarring is a milestone as well (`item.starred` / `daily-task.starred` / `wiki.starred`), fired on every toggle. System entries are never edited / deleted / replied-to and are not keyboard cursor stops — the comment subset drives navigation.

---

## Storage

The renderer talks to **one interface** — `TodoStore` / `TodoClient` ([store/types.ts](../client/store/types.ts)) — and never to `fetch` / `localStorage` / `ipcRenderer` directly. `App.tsx` owns all mutation logic and calls only `store`.

A build-time constant (`TODAILY_STORAGE`, baked via `define`) picks the implementation; there is no runtime branching:

- **`ipc`** (default) — `IpcStore` → the preload `window.todaily` bridge → Electron main → JSON file + Markdown tree. Main owns persistence, milestone diffing, and atomic writes.
- **`memory`** — in-memory; the test/dev fallback.
- **`local`** — a localStorage-only static demo (GitHub Pages). **Not currently built**; reviving it is purely additive, because it shares the JSON blob shape.

Shared behavior lives in `client/domain/` (pure TS, imported by both renderer and main) so every mode agrees: curated milestone generation (`events.ts`), timeline filtering (`timeline.ts`), Markdown (de)serialization, the capture parser. This split is kept even while only `ipc` ships.

**Writes generate milestones.** Each `create` / `update` / `remove` also appends the appropriate curated `SystemLogEntry`(s) to `logs[]` in the same write — atomic with the blob write. The log is **curated, not a full-field audit**: only a handful of milestones are emitted, each carrying a pre-rendered `message` so nothing downstream re-derives wording. (Categories: the `LogType` union in `types.ts`.)

**Main is the single source of truth.** Renderer mutations are optimistic (apply locally, call the store, reconcile on resolve/error). When main mutates data itself (End of day, restore, future import) it pushes `todaily:store-changed` and the renderer re-syncs. Renderer-driven flows main doesn't initiate (log / daily-task / daily-note / wiki edits) **don't** broadcast — the renderer already holds the truth.

---

## Persistence

`ipc` mode persistence is a **hybrid**: a small working-set JSON blob is the source of truth for *active* data, and a Markdown file tree under a configurable **vault** root holds the durable, Obsidian-readable content.

**Working-set JSON** (`userData/data.json`, atomic temp-file + rename, debounced writes):

```jsonc
{
  "items":      [ /* active TodoItems only — archived ones are evicted to files */ ],
  "logs":       [ /* current day only: Activity + System log entries */ ],
  "dailyTasks": [ /* current day only */ ],
  "notes":      ""  /* current day's free-form daily note */
}
```

**No schema version / migration.** The latest shape is the only truth; a breaking change means recreating the data, not migrating it. `load` trusts what it parses (a corrupt file is a hard error).

**Markdown file tree** (the vault; `vault.ts` resolves paths):

```
<vault>/
  todo/<date>/<YYYYMMDD> <slug>.md     # one file per item (active + archived)
  todo/archived.md                     # index of archived items (link + archivedAt + title)
  daily/<date>/YYYYMMDD.md             # the day's exported Timeline + inlined daily tasks
  wiki/<...>/<slug>.md                 # one standalone Wiki page (`/` nests)
```

The `<date>` folder granularity is **user-configurable** (Settings → Directory layout), independently for `todo/` and `daily/`: none (no date folder), `YYYY`, `YYYYMM` (the default), or `YYYYMMDD`. Like `vaultRoot`, the layout is bound once at boot — a change takes effect on the next launch and does **not** move existing files (`vault.ts`; `splitGranularity.ts` owns the choices + `dateDir` helper). `wiki/` is never date-partitioned.

Invariants:

- **`items` holds active items only.** An item's archived-ness is derived from *where it lives*: in `items` → active; listed in `archived.md` → archived. Archived items are **evicted** from the JSON, so their file becomes their only store. Hence the Archived view is built from the `archived.md` index (not `list()`), is read-only and list-only (no kanban — status is frozen), and opens an item by parsing its per-item file.
- **File placement is stable.** A per-item file stays in its creation-time date folder whether active or archived, so archive / restore never moves a file: archive = freshen file + append to `archived.md` + drop from JSON; restore = remove the `archived.md` line + parse the file back into `items`. (Reads locate a file by scanning `todo/` for its frontmatter `id`, so a layout that changed since a file was written still resolves.)
- **Export is mostly one-way.** Writing the tree is an export for Obsidian / AI agents. The **only** read-back path is archived items (browse / restore); general external-edit reconciliation is a non-goal.
- **Write timing:** per-item and daily files are (re)written at [End of day](#end-of-day) (per-item files also for items changed that day). Daily tasks have **no files of their own** — they are inlined into that day's daily file (see [Daily tasks](#daily-tasks)). Wiki pages are the exception — written on edit, since they are durable, not day-scoped.

Item Markdown carries frontmatter (`id` = source of truth) plus `## Description` / `## Notes` / `## Comments` sections (`itemFiles.ts` / `itemMarkdown.ts`). The `## Comments` section serializes the entity's whole `logs[]`: a comment is `- <ISO> <body>`, a system milestone is `- <ISO> ℹ️ <message>` (the same ℹ️ marker as the daily-log export). The system form is **lossy by design** — only `message` round-trips back into an `ItemSystemEntry`; its `type` / `link` are dropped (the day-scoped Timeline copy stays the machine-readable record). The single-level sub-todo rule is enforced here in the main service. Wiki file format is deliberately minimal — see [Wiki](#wiki).

Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; the preload exposes only a typed, whitelisted API, never raw `ipcRenderer`.

---

## End of day

A single user-triggered pipeline (`endOfDay`, a Rail button) finalizes the day in one step:

1. Mirror today's items to per-item Markdown files.
2. Export the day's `logs` + daily `notes` + daily tasks to `daily/<date>/YYYYMMDD.md` (daily tasks are **inlined** into it — no per-task files).
3. Archive `done` top-level items into the tree (`archived.md` row + per-item file, stamping `archivedAt`), cascading to all their children.
4. Clear the day's `logs`, `dailyTasks`, and `notes`; push `todaily:store-changed`.

It is `ipc`-only (a no-op in modes with no vault, which still clear the day's streams).

- **Archiving is top-level.** Only `done` items with no parent are archived; a done **child** is never archived alone — its record stays under its parent until the whole tree is done, then retires together.
- **Undo end of day** restores the cleared `logs` / `dailyTasks` / `notes` from a **session-only, in-memory** snapshot taken just before clearing. It does **not** un-archive items (archiving is one-way) and does **not** delete the files EOD wrote. The snapshot holds only the most recent EOD and is dropped on relaunch.

The daily Markdown file is sectioned: a `# YYYY-MM-DD` heading; the daily note as lede prose (omitted when empty); `## Created` and `## Completed` (from `item.created` / `item.done` milestones, each an Obsidian `[[stem|title]]` wikilink); `## Daily tasks` (a checklist of the day's daily tasks, then a `###` subsection inlining the notes/comments of each task that has them); then `## Activity`, the full chronological stream (one time-prefixed entry per line). A milestone thus appears both in its section and inline in Activity. (Format detail: `export/dailyLog.ts`.)

**Working-day session.** A session opens on `Start day` (or the first day-scoped mutation) and drives the empty-state greeting; `startedAt` persists in the blob, the undo flag is session-only. See `SessionState` in `store/types.ts`.

---

## Capture

The Composer is the single capture surface (the global quick-capture hotkey focuses it). A sent message is parsed as a **Markdown outline** — on the serialized Markdown, not raw keystrokes, because the editor turns `- [ ]` into a checklist node. (`parseMessage.ts`.)

- **Top-level checkbox lines → Todo items.** Each becomes one top-level item (`title` = line text, `horizon = today`); a multi-line message creates N items. These lines are *consumed* (not shown as a note) — the resulting `item.created` milestones appear instead.
- **Checkbox prefix → status** (case-insensitive; no fuzzy matching — `[wait]` does *not* match `waiting`, it stays a note):

  | Prefix                  | Status    |
  | ----------------------- | --------- |
  | `[ ]`, `[inbox]`        | `inbox`   |
  | `[ongoing]`, `[active]` | `ongoing` |
  | `[doing]`, `[focus]`    | `doing`   |
  | `[waiting]`             | `waiting` |
  | `[x]`, `[done]`         | `done`    |

Any other bracket content stays a plain note.
- **Nested content under a checkbox:** a nested checkbox → a sub-item (`parentId`); anything deeper than one level flattens into the sub-item's `description`. Nested non-checkbox lines append to the item's `notes`.
- **Mixed message:** top-level prose alongside checkboxes is posted as one separate Activity log entry — so one message can yield N items *and* one note.
- **No checkbox anywhere → the whole message is one Activity log entry.**

Composer send & newline keys are each a SET drawn from Enter / Shift+Enter / Command+Enter / Option+Enter / Control+Enter (`sendKeys` / `newlineKeys`, with the legacy `enterToSend` boolean as fallback): any send combo sends and any other Enter combo inserts a newline. `sendKeys` always holds at least one key; a key in both sets surfaces a warning (send wins). When the send set includes plain Enter an ephemeral per-draft "Enter inserts a newline" toggle is offered. The inline reply editor has its own pair (`replySendKeys` / `replyNewlineKeys`): it matches the composer by default, or takes an explicit reply-only pair. (UI detail: `Composer.tsx` / `ReplyComposer.tsx`; key model: `client/lib/composerKeys.ts`.)

---

## Timeline

The Sub pane's day-scoped stream (`TimelinePane`). One `logs[]` array, ordered by time, interleaving two `kind`s — rendered differently off `kind`, with no merge step:

- **Activity log** (`kind: "activity"`) — free, editable, deletable notes typed in the Composer. They carry one-level reply threads (Slack-style; replies have no replies). Distinct from a per-item Comment entry.
- **System log** (`kind: "system"`) — generated milestone lines (item created / done / archived / deleted, daily task created / done / deleted, …), rendered from their pre-rendered `message` and linking to the subject. **Edit-immutable but deletable** — never edited (the `message` is the historical record), but the user may delete one from the stream (hover trash / `Delete` on its cursor). They survive their subject being deleted (`subjectTitle` is the fallback label).

A system milestone is dual-written: once into this day-scoped `logs[]` and once (lighter, via `toItemSystemEntry`) into the subject entity's own `logs[]`, shown in its Comments pane. The two copies are **independent** — deleting the timeline copy (`removeLog`) does not touch the entity copy, and deleting it from the Comments pane (`onRemoveComment`, by id) does not touch the timeline copy.

Layout is flat and chronological (each entry time-prefixed, e.g. `14:32`); richer grouping is deferred. `removeLog` is a physical delete for now (`deletedAt` is a reserved field for a later logical-delete switch).

---

## Daily tasks

The Daily tasks pane lists the day's Daily tasks; each has its own notes page (`#/daily-task/:id`). A Daily task is the day's **simple, routine to-do** — lightweight (activity-like), in contrast to the heavier, has-a-completion-condition Todo item (project-like). It is **day-scoped** like the Timeline — it lives in JSON only for the current day, is inlined into that day's `daily/<date>/` file at End of day, then cleared.

- **No special semantics.** Todaily treats a Daily task as a plain entity — there is no built-in notion of a "meeting" or any other category. If the user wants to mark some as meetings (or anything else), that is just a user-applied **tag** ([Tags](#tags)); the app never special-cases it.
- **Not a Todo item.** No status / horizon / size / parent — a separate, simpler entity, never archived (the day's daily log is its durable record).
- Created from a registration popover (one title per line); renamed / deleted in place; completed via a checkbox (a manual flag, not clock-derived). Creation and deletion are milestones too: each new task appends a dual-written `daily-task.created` System log entry (like `item.created`), and deleting one appends a Timeline-only `daily-task.deleted` entry (like `item.deleted` — the task is gone, so nothing to dual-write). Neither Promotion nor End of day routes through the delete path, so neither fires a `daily-task.deleted`.
- **Starrable**, mirroring a Todo item: a `starred` flag toggled from the row, the notes page, or the `*` key in the Daily tasks region. Each toggle appends a `daily-task.starred` System log entry (like `item.starred`), fired on every change.
- **Completion is a milestone, recorded once.** The first `false → true` (guarded by `completedAt == null`) stamps `completedAt` and appends one `daily-task.done` System log entry; unchecking / re-checking never re-fires it.
- The notes page mirrors the Wiki / Todo detail surface: a fixed title + tags, a borderless long-form body, and a pinned Comments pane.
- Opening a `#/daily-task/:id` that has left today's list shows an "exported at end of day" notice, not an error.
- The daily-log inline is a **write-only export** — daily tasks are recreated fresh each day, never parsed back from the tree.
- **Promotion.** A Daily task that turns out to be a real project can be promoted into a Todo item (`promoteDailyTask`): a new item is minted carrying the task's `title` / `notes` / `tags` / `starred` and its **human** comments (the task's own day-scoped system milestones do not carry over), landing as fresh active work (`inbox` / `today`); the source daily task is then removed. The milestone is dual-written as an `item.created` typed entry phrased as a promotion, so the new item shows up in the daily log's Created section like any other. Reachable from the Daily task detail header (↗ Promote to Todo); App confirms first (one-way) and opens the new item. The reverse (demoting a Todo item) is intentionally not supported.

---

## Daily notes

One free-form Markdown document scoped to the current day (`notes`), distinct from the append-only Timeline stream: the Timeline is discrete entries, the daily note is one editable document for reflective prose. Day-scoped — exported as lede prose into the daily file and cleared at End of day.

Surfaced as the **Daily notes view** (Notes mode, Rail toggle): a full-page Main-pane document that keeps the Timeline + Composer pinned below as the Sub pane. Autosaved (debounced) on edit, renderer-driven (no broadcast). `[[wikilink]]` works inside it.

---

## Wiki

Standalone named long-form pages — global (not attached to any task), linked by `[[Name]]` from any Markdown editor. (`WikiPage` in `types.ts`; file format in `wikiMarkdown.ts`; editor integration in `client/lexical-wikilink/`.)

- **`[[Name]]`** (and `[[Name|alias]]`) is recognized in every editor; clicking navigates to `#/wiki/<name>`. A page that doesn't exist opens empty and is created on first edit (Obsidian-style). No `[[` autocomplete yet.
- **Durable, not day-scoped, never archived.** Written to `wiki/<slug>.md` on edit (not deferred to EOD). A `/` in the name is a directory separator (`[[a/b]]` → `wiki/a/b.md`); each segment is slugged independently. The slug is a lossy filename, so two display-names that slug alike share storage (accepted — matches how Obsidian filenames can't hold those chars).
- **Starrable**, mirroring a Todo item / Daily task: a `starred` flag toggled from the Wiki index row or the page header. Each toggle dual-writes a `wiki.starred` milestone (like `item.starred`), fired on every change. In the Wiki index, **star-on-top** is an orthogonal toggle (not a third sort mode): when on, starred pages float to the top and the chosen Recent / Name sort still orders each band. The flag lives in the page's frontmatter (below), so the index scan reads each file to surface it — one read per page, acceptable for a personal vault.
- **Obsidian-clean file format.** A page with no tags, no comments, and not starred is its `body` *verbatim* — no Todaily frontmatter (the filename is the identity). When any of those exist, Todaily manages a fixed set: a single `tags:` frontmatter line, a single `starred: true` frontmatter line (present only while starred), and a trailing `## Comments` section; every other line (including foreign frontmatter) is carried through unchanged. Documented lossiness: a body ending in its own `## Comments` heading collides with the managed section, and comment ids are minted fresh on parse.
- **Rename / delete** move / remove the file; a rename onto a name held by a *different* page is refused (`wiki-rename-conflict`, no clobber). Wikilink references elsewhere are **not** rewritten (dangling, Obsidian-style).
- **Known asymmetry:** a page created *in Obsidian* lands in Obsidian's new-note folder, not `wiki/`, so Todaily won't find it. Symmetric vault-wide resolution + a configurable creation folder are deferred.

---

## Tags

Free-form labels on items, daily tasks, and wiki pages (`tags[]`), plus inline `#foo` tokens in activity-log note bodies (`client/lexical-hashtag/`). Two cross-cutting surfaces, both scoped to the **current working set only** — active items, all wiki pages (a `wiki/**/*.md` scan), and the day's daily tasks + log notes. Archived items and past EOD exports are **not** searched (a documented first-cut limit). Tags are also how a user can categorize daily tasks (e.g. a `#meeting` tag) — Todaily attaches no meaning of its own ([Daily tasks](#daily-tasks)).

- **Tag search** (`#/tag/:name`, reached by clicking any `#foo` token) — everything carrying a tag, grouped by kind (`searchTag` → `TagSearchResult`). Matching is case-insensitive.
- **Tags index** (Tags Main-mode, a Rail peer view) — every distinct tag with its count (`listTags`), merged case-insensitively (display keeps first-seen casing).

---

## Rich text

`description` / `notes` / comment bodies / activity-log bodies are **Markdown strings** edited with one Lexical editor (`MarkdownEditor.tsx`), so storage stays plain text (no Lexical JSON). The editor is the author's `etude-lexical-markdown`, **vendored** under `client/lib/lexical-markdown/` so it can be patched in place — see that dir's `VENDOR.md` for the local changes (notably the generic `[[wikilink]]` / `#hashtag` extension seams). List / kanban rows are plain React; only these rich-text areas use Lexical.

---

## Keyboard

Keyboard navigation is built (`useKeyboardNavigation` / `keyboardDispatch` / `shortcuts.ts`; help via `ShortcutHelp`). The model worth stating: a **Cursor** (per-pane keyboard-focus position, moved by click or keys) and a Rail / pane focus hierarchy. The binding table and dispatch logic are the source of truth in code. An optional context **hint bar** (the `hintBar` setting) shows the focused pane's pressable keys.

---

## Commands

User-provided **slash commands** are external executables that extend the app without code changes. They live in a directory the user picks in Settings (`commandsDir`); leaving it unset keeps the feature **off** (opt-in, since this runs arbitrary executables the user placed there — single-user / local by design, matching the rest of the app).

The **Command palette** (⌘K, `CommandPalette.tsx`) lists every executable file in that directory **and its subdirectories**, filters as you type, and runs the selected one. A command that declares arguments first collects them in a small form (argv order).

A command's **id** is its path relative to `commandsDir` with the extension dropped and separators normalised to `/` — so `foo/bar.sh` is the command `foo/bar`, not `bar`. The id is unique per file and is what the renderer runs a command by; `@todaily.title` only overrides the *display* name (two files may declare the same title without colliding). Recursion ignores symlinked directories, so there is no loop risk.

**Metadata** (optional, Raycast-style) is read from the file's head comments — any line, after a leading `#` / `//` / `--` / `;` / `rem` marker is stripped, matching `@todaily.<key> <value>`:

- `@todaily.title` — display name (defaults to the filename without extension)
- `@todaily.description` — one-line description
- `@todaily.arg <name> <type> <placeholder>` — one declared positional argument (repeatable, ordered; `type` is only `text` for now)

A binary (a NUL byte in the head) or a script without metadata still works — it falls back to its filename as the name, with free-form (no declared) args.

**Execution** (main process, `commandService.ts`): the file is `spawn`ed directly (relying on its shebang) with the form's values as positional args, `cwd` set to the commands directory, and the app environment plus `TODAILY_COMMANDS_DIR` / `TODAILY_DATE` / `TODAILY_VAULT_ROOT`. A run is killed after 15s. The directory is re-read from settings on every call, so a directory change needs no restart.

**Contract**: the command prints JSON to stdout describing one or more *actions*; the main process only parses the JSON (a non-zero exit, a timeout, or unparseable output is an error surfaced as a toast). The renderer validates the parsed value into actions (`domain/commandActions.ts`, the source of truth for the schema) and dispatches each through the **existing mutators** — App stays the sole mutation owner that talks only to `store`.

The accepted top-level shapes all normalise to a flat action list: a single action object, an array of them, or an `{ "actions": [...] }` envelope. Validation is **per-action and partial** — valid actions dispatch, each rejected one is reported (`ValidateResult.errors`) so a command can partially succeed. An empty / `null` output is valid and a no-op (a command that did its work without asking the app to do anything).

**`append-log`** — append a Markdown note to the Timeline (maps to `store.appendLog`).

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `action` | `"append-log"` | yes | Discriminant. |
| `body` | string | yes | Markdown body; must be non-empty after trimming, else the action is rejected. |

**`create-daily-task`** — register one or more dailyTasks in the day-scoped Daily tasks list (maps to `addDailyTasks` plus a notes write per draft).

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `action` | `"create-daily-task"` | yes | Discriminant. |
| `items` | array | yes | One draft per dailyTask; must yield ≥1 valid entry, else rejected. |
| `items[].title` | string | yes | Trimmed; an entry with a blank/missing title is **silently dropped** (not an error). |
| `items[].notes` | string | no | Markdown notes. |
| `items[].star` | boolean | no | Maps to the dailyTask's `starred` flag (note the JSON key is `star`). |
| `items[].tags` | string[] | no | Non-strings ignored; each tag is `#`-stripped, trimmed, blanks dropped, deduped (mirrors `TagInput`). A malformed/empty result is omitted rather than rejecting the draft. |

The union is open — `create-item` and others can be added later without changing the transport.

**Built-in commands (future direction).** Today every palette entry is an *external* executable from `commandsDir`. The palette is meant to grow into the app's single command surface: alongside user scripts it should also host **built-in commands** — first-class app operations like "add a Todo item", "start the day", or "open Settings" — that run **in-process** (straight through the existing mutators) rather than spawning anything. The intended shape when it lands: built-ins and external commands coexist in one filtered list (likely visually grouped or namespaced, e.g. a leading `>` for built-ins so they never collide with a `foo/bar` script name); a built-in declares its args the same way an external command does (so the same argument form is reused); and selecting one dispatches the same `commandActions` it would emit. This keeps the palette's "pick → optionally fill args → dispatch an action" flow uniform across both sources. **Not built yet** — recording the intent so the discovery, naming, and action plumbing stay friendly to it.

---

## Non-goals

- Multi-user, accounts, real-time sync, sharing.
- Sync / migration *between* storage modes (each owns its own data).
- General two-way reconciliation with externally-edited files — export is one-way; the only read-back is the archived restore path ([Persistence](#persistence)). Editing Wiki files outside the app is likewise not a supported round-trip.
- Arbitrary sub-todo nesting (single level only — [Sub-todos](#sub-todos)).
- Mobile / touch-optimized drag & drop.

Deferred (not commitments): `[[` input autocomplete, richer Timeline grouping / threading, persisting the selected Main mode, and any two-way file sync.
