# Todaily — Specification

A keyboard-friendly (eventually), mouse-first personal TODO app with two
orthogonal axes — **status** (workflow) and **horizon** (when) — presented as
two interchangeable board views (list / kanban) plus a full-page detail view.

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

- Single-user, local-first personal task manager.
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
- Mobile/touch-optimized drag & drop.
- Arbitrary sub-todo nesting (single level only — see §3.4).

---

## 2. Concepts

The model has **two orthogonal axes**:

| Axis        | Values                                   | Meaning                       |
| ----------- | ---------------------------------------- | ----------------------------- |
| **Status**  | Inbox → Active → Focus → Waiting → Done     | Workflow state of the item    |
| **Horizon** | Today / Week / Someday / Archived        | When the user intends to act (Archived = retired, terminal — §3.3) |

The **List** and **Kanban** views are two lenses over the same data:

- **List** groups/orders within one horizon; status shown as an inline pill.
- **Kanban** shows one horizon split into status columns.

The horizon is chosen by tabs; the view (list/kanban) is a toggle. Both are
equal first-class views.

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
active  "Active"    started/committed, but not pushing on it right now
focus   "Focus"     currently being worked on (over a broad window, not this exact instant)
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
}
```

- All methods are `async` so every backend shares one calling convention (the
  `ipc` store is genuinely async — it round-trips to the Electron main process;
  the localStorage store resolves immediately).
- `update` takes a partial patch; the store computes the diff for events.
- `NewItem` = `Item` minus server-assigned fields (`id`, `createdAt`,
  `updatedAt`, `sortOrder` may be assigned by the store).

### 4.2 Implementations

```
client/store/
  index.ts        // selectStore(): TodoStore  — picks impl from build flag
  types.ts        // Item, ItemEvent, NewItem, TodoStore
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

### 5.1 Board chrome (`Toolbar`)

- App name; **horizon tabs** (Today / Week / Someday); **List/Kanban** toggle.
- **Search** box (matches title + detail), **★ starred-only** filter,
  **Hide done** filter. Filters apply within the selected horizon.
- **Archived toggle:** an archive-box icon in the right-hand filter cluster, next
  to ★. It is deliberately **not** a 4th horizon tab — Archived behaves
  differently (read-only, list-only, no kanban), so it sits apart from the
  Today/Week/Someday tabs rather than implying the same interactions. Activating
  it enters the Archived view (§5.9); the horizon tabs and List/Kanban toggle are
  dimmed/disabled while it is active (same treatment as the all-horizons board).
- **Actions:** an **Archive done** button (manual end-of-day → `todaily:archive-done`,
  §6.3 / §8) and an **Export** action (one-way Markdown/JSON for Obsidian / AI,
  `todaily:export`, §8). Export is `ipc`-only (no-op in the `local` demo).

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

- One column per status in `STATUS_ORDER` (5 columns). `Focus` column accent =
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
  "schema": 1,
  "items":  [ /* Item — tags[] and comments[] inline */ ],
  "events": [ /* ItemEvent */ ]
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
| `todaily:archive-done` | —                   | `Item[]` (updated) |
| `todaily:export`       | —                   | export summary     |

**send (main → renderer):**

| Channel                   | When                                                          |
| ------------------------- | ------------------------------------------------------------- |
| `todaily:focus-capture`   | global hotkey pressed → bring window front, focus quick input |
| `todaily:store-changed`   | main mutated data itself (archive-done, future import) → re-sync |
| `todaily:external-change` | only if two-way file sync is added later                      |

- `Item` JSON carries `tags` and `comments` inline.
- `update` / `archive-done` diff old vs new and append the `ItemEvent`(s) in the
  same write — atomic with the blob write (§3.5).

### 6.4 `local` demo mode (currently spec'd out)

The static GitHub Pages demo keeps the **same blob** (§6.2) under a namespaced
`localStorage` key instead of a file:

```jsonc
// key: "todaily/v1"
{
  "schema": 1,
  "items":  [ /* Item — tags[] and comments[] inline */ ],
  "events": [ /* ItemEvent */ ]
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
  `archive-done` works (pure data mutation).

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
  domain/ (or shared/)  # types.ts, selectors.ts, diff→events, status/horizon
                        #   constants — pure TS shared by renderer AND main
  components/           # existing UI incl. MarkdownEditor.tsx (Lexical)
  App.tsx               # talks only to `store`
electron/
  main/
    index.ts            # app lifecycle, window, single-instance lock
    ipc.ts              # ipcMain.handle → service
    store/
      service.ts        #   CRUD, diff→events, reorder, single-level rule, archiveDone
      fileStore.ts      #   JSON persistence (data.json, atomic write)
    integrations/       # shortcuts (global hotkey), tray, notifications
    export/obsidian.ts  # Item[] → Markdown/JSON (manual, one-way)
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
- Empty/zero states, loading states, error handling for `IpcStore`.
- GitHub Pages base path / asset `publicPath`.
- **End-of-day archive (manual, decided):** archiving `done` items is a
  **user-triggered action**, not an automatic timer. A toolbar button invokes
  `todaily:archive-done` (§6.3), which moves all `done` items to `archived` via
  the normal horizon change (§3.3) and stamps `archivedAt`. (Auto/scheduled
  archiving was considered and dropped.)
- **Export (manual, one-way):** a toolbar action invokes `todaily:export` to
  write the current items out as Markdown / JSON for Obsidian / AI agents
  (main-only; a no-op in `local`). Reading those files back is a non-goal (§1).

> TODO(user): list any remaining specific dissatisfactions so they can be folded
> into the spec before implementation.
```
