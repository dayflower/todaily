# Activity Log — Implementation Plan

How to build the **activity log** (a Slack-style, day-scoped timeline that
interleaves user notes with curated task "milestone" events) on top of the
existing Electron + JSON app. The *what* and the design decisions are settled in
[SPEC.md](SPEC.md) (§3.5, §3.7, §4.1, §5.10, §6.2–§6.3, §8) and the decision
record [PLAN-ACTIVITY-LOG.ja.md](PLAN-ACTIVITY-LOG.ja.md); this document is the
*how* — the ordered, file-level work to get there. It follows the phased style
of [PLAN-ELECTRON.ja.md](PLAN-ELECTRON.ja.md).

> Baseline: PLAN-ELECTRON Phases 1–6 are done. `ipc` mode is live, the domain
> layer and `TodoStore`/`TodoClient` seam exist, and `App.tsx` talks only to
> `store`. We extend those seams rather than reshaping them.

---

## 0. Scope & guiding constraints

In scope (this plan delivers all of it):

- A new `LogEntry` entity and a third persisted array `logs[]` (schema bump 1→2).
- A merged, time-ordered **timeline** (`logs` + curated `events`), day-scoped.
- The two-pane window shell (collapsible TODO board over the activity log).
- The Slack-style **composer** with Enter-to-send + invertable newline toggle.
- The send-time **Markdown-outline parse** that splits a message into TODO
  item(s) and/or a note (§5.10).
- Store/IPC surface: `timeline` / `appendLog` / `editLog` / `removeLog` /
  `end-of-day`, plus the daily-Markdown export.

Out of scope (kept as SPEC non-goals / "Open"): in-app browsing of past days, a
date navigator, richer timeline grouping/threading, the `local` demo revival,
two-way file sync, standalone Wiki.

Cross-cutting constraints to honor throughout:

- **Pure-TS domain discipline** — parsing, timeline merge, and the
  curated-event mapping live in `client/domain/` so both renderer and main can
  import them, and they are unit-tested without React/Electron.
- **Main is the single source of truth** — `logs` live in the JSON blob; the
  renderer only round-trips through `store`. The parse runs in the renderer
  (it owns Lexical/Markdown), then calls `store.appendLog` and/or `store.create`
  (SPEC §6.3). Main stays pure storage.
- **`ItemEvent` stays a full, immutable audit log** — the timeline is a *view*
  that curates which events surface as system messages; nothing about the
  existing diff/event pipeline changes.
- Run Biome + `npm run typecheck` + `npm test` before each phase is "done".

---

## 1. Phase A — Domain types & pure logic

No persistence or UI yet; land the shared, testable core first.

### A1. Types — `client/domain/types.ts`

Add the entity and the timeline union:

```ts
export interface LogEntry {
  id: string;          // hqid7 newString()
  body: string;        // Markdown (Lexical-edited)
  createdAt: string;   // ISO
  editedAt: string | null;
  deletedAt: string | null; // reserved; physical delete for the first cut (§8)
}

// A tagged union so the UI renders user notes vs system messages differently.
export type TimelineEntry =
  | { kind: "log"; at: string; entry: LogEntry }
  | { kind: "event"; at: string; event: ItemEvent; itemId: string; text: string };
```

`text` is the pre-rendered human-readable system-message line
(e.g. `Marked 'Buy milk' as Done`); building it in the domain layer keeps the UI
dumb and the wording unit-tested. The `at` field is hoisted onto both arms so
sorting/day-scoping never reaches inside.

> Decision (first cut): **physical delete** for `removeLog` — drop the entry
> from `logs[]`. `deletedAt` stays on the type as a reserved field so switching
> to logical delete later is additive (SPEC §8 open item). Documented in code.

### A2. Curated system messages — `client/domain/timeline.ts` (new)

Pure module, the heart of the view layer:

- `CURATED = { created, status→done, horizon→archived, deleted }` — the only
  events that become system messages (SPEC §3.5 "Timeline surface").
  - `created` → `field === "created"`.
  - done → `field === "status" && newValue === "done"`.
  - archived → `field === "horizon" && newValue === "archived"`.
  - deleted → `field === "deleted"`.
- `eventToText(event, itemTitle): string` — renders the line. Needs the item's
  title, so the caller passes a `(itemId) => title` lookup (deleted items won't
  be in `items`, so fall back to the event/last-known title — see A2 note).
- `buildTimeline(logs, events, items, { day }): TimelineEntry[]` —
  1. map curated events → `event` entries (skip non-curated),
  2. map `logs` → `log` entries,
  3. concat, filter to `day` (local calendar day; default = today),
  4. sort by `at` ascending (newest at the bottom, matching the UI; ties broken
     by `ItemEvent.id` / insertion order for determinism).

  Day-scoping note: the blob already only holds the current day's `logs` (they
  are cleared on end-of-day, §3.7), but `events[]` is the full historical audit
  log — so the day filter is **required** for events and effectively a no-op for
  logs. Compute the day boundary from local time.

> A2 note (deleted-item titles): a `deleted` system message references an item
> no longer in `items`. Resolve the title from the most recent `title`/`created`
> event for that `itemId` in the audit log, falling back to the id. Keep this in
> the lookup helper so `eventToText` stays pure.

### A3. Message parse — `client/domain/parseMessage.ts` (new)

The send-time note-vs-task split (SPEC §5.10). **Operates on serialized
Markdown**, never raw keystrokes (Lexical turns `- [ ]` into a checklist node, so
parse the output). Pure and heavily unit-tested.

Signature:

```ts
export interface ParsedDraft {
  // one per top-level checkbox line
  items: Array<{
    title: string;
    status: Status;
    children: Array<{ title: string; status: Status; detail: string }>; // sub-items
    wiki: string; // nested non-checkbox lines appended here
  }>;
  note: string | null; // top-level prose → one LogEntry; null if none
}

export function parseMessage(markdown: string): ParsedDraft;
```

Algorithm:

1. Parse the Markdown into an outline (list tree + top-level prose blocks). A
   minimal line-based parser is enough — detect list items, their indent depth,
   and checkbox syntax; everything else is prose. (We don't need a full CommonMark
   parser; the composer's output is constrained.)
2. **Bracket → status** map (case-insensitive; exact tokens only — SPEC §5.10):
   `[ ]`/`[inbox]`→inbox, `[active]`→active, `[focus]`→focus, `[waiting]`→waiting,
   `[x]`/`[done]`→done. **Any other bracket content (`[foo]`, `[wait]`) is NOT a
   task** — that line stays prose.
3. **Top-level checkbox lines → `items[]`** (N items), `title` = line text,
   `horizon` fixed to `today` (assigned by the caller, not here).
4. **Nested under a checkbox:**
   - nested **checkbox** → a `child` (sub-item). Single-level rule (§3.4):
     anything deeper than one level is **flattened into the sub-item's `detail`**
     (append the deeper lines as text).
   - nested **non-checkbox** lines → appended to that item's `wiki`.
5. **Top-level prose** (not a child of any checkbox), when checkboxes also exist
   → collected into `note` (one `LogEntry`).
6. **No checkbox anywhere → `note` = the whole message**, `items = []`.

Return drafts; the renderer (Phase D) maps them to `store.create` / `appendLog`
calls. Keep `parseMessage` free of id-minting and timestamps.

### A4. Tests — `client/domain/parseMessage.test.ts`, `timeline.test.ts`

Cover the matrix that the prose decided is easy to get wrong:

- plain note (no checkbox); single `[ ]` task; each bracket→status token;
  unknown bracket stays a note; `[X]`/`[DONE]` case-insensitivity.
- multi-line → N items; nested checkbox → sub-item; depth-3 → flattened into
  sub-item `detail`; nested prose → `wiki`.
- mixed message → N items **and** one note.
- timeline: only curated events surface; ordering (asc, ties by id); day filter
  excludes yesterday's events; deleted-item title resolution.

**Done when:** types compile, both pure modules have green tests, no UI/store
touched yet.

---

## 2. Phase B — Persistence (schema bump + service)

### B1. `electron/main/store/fileStore.ts`

- `PersistedBlob`: `schema: 2`, add `logs: LogEntry[]`.
- `emptyBlob()` → `{ schema: 2, items: [], events: [], logs: [] }`.
- `load()` migration: accept schema 1 (no `logs`) and **upgrade to 2** by adding
  `logs: []`; accept schema 2 as-is; reject anything else. (Keep the existing
  "malformed = hard error" stance.) This is a real migration step, not just a
  version flip — it backfills the new field for existing `data.json` files.

### B2. `electron/main/store/service.ts` (`TodoService`)

- Hold `private logs: LogEntry[]` from the loaded blob; include it in `persist()`
  (`{ schema: 2, items, events, logs }`).
- Implement the new `TodoStore` methods:
  - `timeline()` → `buildTimeline(this.logs, this.log, this.items, { day: today })`
    (reuses the Phase A pure fn; main does the merge so `local`/memory share it).
  - `appendLog(body)` → mint id (`newString()`), `createdAt = now()`,
    `editedAt = null`, `deletedAt = null`; push; `persist()`; return the entry.
  - `editLog(id, body)` → set `body`, `editedAt = now()`; `persist()`; return.
  - `removeLog(id)` → physical delete (filter out); `persist()`.
- `endOfDay()` (new `TodoClient` action, see B3): export today's `logs` +
  curated events to a daily Markdown file (Phase C), then **clear that day's
  `logs`** from the blob, `persist()`, and return an export summary. `items` /
  `events` are untouched (§3.7). Main-only.

> `appendLog`/`editLog`/`removeLog` do **not** emit `ItemEvent`s — log entries
> are their own stream, separate from the item audit log. Only `store.create`
> (from a parsed task) produces `created` events, which then surface in the
> timeline as system messages.

### B3. Store interface — `client/store/types.ts`

- Re-export `LogEntry`, `TimelineEntry`.
- Add to `TodoStore`: `timeline()`, `appendLog(body)`, `editLog(id, body)`,
  `removeLog(id)`.
- Add to `TodoClient`: `endOfDay(): Promise<ExportSummary | null>` (main-initiated,
  like `archiveDone`/`export`; `null` where there is no filesystem).

### B4. `client/store/memoryStore.ts` (test/fallback)

Mirror the service: hold `logs`, implement the four reads/writes + `timeline()`
using the same `buildTimeline`. `endOfDay()` clears the day's logs (pure
mutation) but writes no file → returns `null` (no fs), matching SPEC §6.4.

### B5. Tests

- `fileStore.test.ts`: schema-1 blob upgrades to schema-2 with `logs: []`;
  round-trips `logs`.
- `service.test.ts`: append/edit/remove log; `timeline()` interleaves a log and
  a curated event in time order; `endOfDay()` clears `logs` and keeps
  `items`/`events`.
- `memoryStore.test.ts`: same log CRUD + timeline behavior (parity with service).

**Done when:** persistence round-trips `logs`, migration works on an existing
schema-1 file, service + memory store have parity, tests green.

---

## 3. Phase C — IPC wiring + daily export

### C1. Daily Markdown export — `electron/main/export/dailyLog.ts` (new)

`exportDailyLog(logs, events, items, dir, day): Promise<ExportSummary>`:

- Render a **flat, chronological list** (first cut, SPEC §8): build the timeline
  for `day` via `buildTimeline`, then one line/block per entry **prefixed with
  its time of day** — e.g. `- 14:32 …` for notes, `- 14:32 ✓ Marked '…' as Done`
  for system messages.
- Filename: Obsidian daily-note style `YYYY-MM-DD.md` in the chosen dir.
- Reuse `obsidian.ts`'s `safeName`/dir-creation patterns where useful; keep it
  one-way (SPEC §1).

### C2. `electron/main/ipc.ts`

Register the new invoke channels delegating to the service (thin handlers, per
the existing convention):

| Channel              | → service                          |
| -------------------- | ---------------------------------- |
| `todaily:timeline`   | `service.timeline()`               |
| `todaily:log-append` | `service.appendLog(body)`          |
| `todaily:log-edit`   | `service.editLog(id, body)`        |
| `todaily:log-remove` | `service.removeLog(id)`            |
| `todaily:end-of-day` | pick dir → `service.endOfDay(dir)` → `broadcastStoreChanged()` |

`end-of-day` is a main-initiated mutation (it clears `logs`), so it **must**
`broadcastStoreChanged()` like `archive-done` does, so the renderer re-syncs the
timeline. Reuse `pickExportDir()` for the destination (or default to the
configured export dir — see Open questions).

### C3. Bridge contract — `client/store/ipcBridge.ts`

Add `timeline`, `appendLog`, `editLog`, `removeLog`, `endOfDay` to
`TodaiilyBridge` (this is the shared type both preload and `IpcStore` are checked
against, so adding here forces both sides to implement them).

### C4. Preload — `electron/preload/index.ts`

Add the five `ipcRenderer.invoke` one-liners to the `bridge` object (whitelist).
No new `send` channels needed — `end-of-day` reuses `todaily:store-changed`, and
`focus-capture` already exists (Phase D repoints it).

### C5. `client/store/ipcStore.ts`

Add the five method pass-throughs (`timeline`, `appendLog`, `editLog`,
`removeLog`, `endOfDay`) over `bridge()`.

**Done when:** `npm run typecheck` passes (the shared `TodaiilyBridge` keeps
preload ↔ IpcStore in lockstep), and the renderer can round-trip a log entry to
disk end-to-end (manual smoke test via `npm run dev`).

---

## 4. Phase D — Renderer UI (two-pane shell, composer, timeline)

### D1. Composer — `client/components/Composer.tsx` (new)

A `MarkdownEditor` pinned at the bottom of the log pane (SPEC §5.10 "Composer").

- **Enter sends, Shift+Enter newlines** by default; a toggle inverts it, and
  **sending resets the toggle to off** (ephemeral state).
- **Keyboard interception problem:** the vendored `LexicalMarkdownEditor` has no
  `onSubmit`/`onEnter` prop and owns Enter (it inserts a newline / splits the
  list). The editor is **vendored for exactly this kind of patch**
  (`client/lib/lexical-markdown/`, see VENDOR.md). Plan:
  - Add an optional `onEnter?: (e) => boolean` prop to the vendored editor that
    registers a `KEY_ENTER_COMMAND` handler at high priority; returning `true`
    consumes the event (suppresses the default newline). Honor Shift via the
    event's `shiftKey`.
  - `Composer` passes `onEnter` that: in normal mode, plain Enter → submit
    (return true), Shift+Enter → newline (return false); inverted mode swaps.
  - On submit: read the current serialized Markdown (the editor already emits it
    via `onChange`; keep the latest in a ref), call `onSend(markdown)`, then
    clear by bumping the editor `key` (the established remount-to-clear pattern,
    SPEC §5.5), and reset the invert toggle.
- Expose a `ref`/imperative `focus()` so the global hotkey can focus it (D4).

> If patching the vendored editor proves fiddly, the fallback is a capture-phase
> `keydown` listener on the composer wrapper that pre-empts Enter before Lexical
> sees it — but the in-editor command is cleaner and is the recommended path.

### D2. Activity log pane — `client/components/ActivityLog.tsx` (new)

- Renders the `TimelineEntry[]` newest-at-bottom, **auto-scrolled** to the end on
  new entries. Flat chronological list; each line prefixed with **time of day**
  (`14:32`).
  - `kind: "log"` → an editable/deletable bubble (inline edit via a
    `MarkdownEditor`, a delete affordance). Edit → `store.editLog`; delete →
    `store.removeLog`.
  - `kind: "event"` → a **read-only** system line that links to the item
    (`#/item/:id`, reusing the hash route); never editable.
- Hosts the `Composer` at the bottom; `onSend` runs the parse→dispatch (D3).

### D3. Send pipeline — in `App.tsx` (the only mutation owner, SPEC §4.4)

`onSend(markdown)`:

1. `const parsed = parseMessage(markdown)` (Phase A).
2. For each `parsed.items[i]`: `store.create(draft)` with `horizon: "today"`,
   `status` from the bracket; then for each child, `store.create({ ...child,
   parentId: created.id, horizon: "today" })`. Reuse the existing optimistic
   `createItem` shape (mint nothing — the store owns ids/timestamps).
3. If `parsed.note`: `store.appendLog(parsed.note)`.
4. After writes resolve, refresh the timeline (and `items`, since `create`
   produced rows). The `created` system messages appear in the timeline; the
   consumed checkbox lines are **not** shown as note bubbles (§5.10).
5. Errors → the existing toast/rollback convention.

Add timeline state: `const [timeline, setTimeline] = useState<TimelineEntry[]>([])`,
loaded on mount and refreshed (a) after `onSend`, (b) on `store.subscribe`
(`store-changed` — covers end-of-day and archive-done milestone events), and
(c) after any item mutation that produces a curated event (done/archive/delete/
create). Simplest correct approach: fold a `store.timeline()` call into the
existing `refresh()` and call `refresh()` after item writes too — for a
single-user dataset the extra round-trip is cheap. (A `revision`-based delta can
come later, SPEC §4.4.)

### D4. Two-pane shell — `App.tsx`

- Replace the single `<main>` board with a **vertical split**: TODO board (top)
  over `ActivityLog` (bottom). The detail page (`#/item/:id`) stays a
  **full-window** view that replaces the split (already the case — just render
  `ActivityLog` only in the board branch).
- **Collapsible TODO pane:** a collapse control; collapsed, show a one-line
  summary — item count and how many are done (derive from `items`) — so the log
  gets full height (SPEC §5.10). Store the collapsed flag in component state.
- **Repoint quick-capture:** the global hotkey (`todaily:focus-capture`) now
  focuses the **composer**, the single capture surface (SPEC §5.10 / §6.3).
  Swap `quickCaptureRef` (toolbar input) for the composer's `focus()`. Decide
  whether to keep the toolbar's "Add a task" input at all (see Open questions) —
  recommended: **remove it** to make the composer the one capture surface, and
  drop the now-unused `onCreate`/`quickCaptureRef` plumbing from `Toolbar`.

### D5. Toolbar — `client/components/Toolbar.tsx`

- Add an **End of day** action button → `store.endOfDay()` (alongside
  Archive-done / Export). Toast the summary; no-op/notice outside `ipc`.
- Remove the quick-capture input if D4 consolidates capture into the composer.

### D6. Styling

Tailwind v4, lucide icons, matching the existing density. The split uses
`flex-col` with the board in a scroll area and the log pane a fixed-ish bottom
region (composer pinned, timeline scrolls). Reuse `MarkdownEditor` styling for
note bubbles.

**Done when:** in `npm run dev` you can type a note and see it appear; type
`- [ ] buy milk` and see a Today task created (no note bubble) with a `created`
system line in the timeline; mark it done → a "Done" system line appears; edit
and delete a note; collapse the TODO pane; the global hotkey focuses the
composer; End-of-day writes `YYYY-MM-DD.md` and clears the day's notes.

---

## 5. Phase E — Polish, docs, verification

- **AGENTS.md / SPEC cross-refs:** update the "Current state" note in AGENTS.md
  to record the activity log as built (mirrors how Phases 1–6 are logged), and
  flip the SPEC's activity-log items from "spec'd, not yet built" to implemented
  where true.
- **Empty/zero states:** empty timeline ("No activity yet."), composer
  placeholder.
- **Error handling:** parse of pathological Markdown never throws (defensive
  fallback: treat as a plain note); IpcStore failures surface via the toast.
- **Biome + typecheck + full test run** green; manual smoke per Phase D "Done".
- Consider a `/verify` pass driving the real Electron app for the send-pipeline
  and end-of-day flows.

---

## 6. File-change summary

New:
- `client/domain/timeline.ts` (+ `timeline.test.ts`)
- `client/domain/parseMessage.ts` (+ `parseMessage.test.ts`)
- `client/components/ActivityLog.tsx`, `client/components/Composer.tsx`
- `electron/main/export/dailyLog.ts` (+ test)

Changed:
- `client/domain/types.ts` — `LogEntry`, `TimelineEntry`.
- `client/store/types.ts` — `TodoStore` + `TodoClient` additions, re-exports.
- `client/store/ipcBridge.ts`, `client/store/ipcStore.ts`,
  `client/store/memoryStore.ts` — new methods.
- `electron/main/store/fileStore.ts` — schema 2 + migration + `logs`.
- `electron/main/store/service.ts` — `logs`, log CRUD, `timeline`, `endOfDay`.
- `electron/main/ipc.ts`, `electron/preload/index.ts` — new channels.
- `client/App.tsx` — two-pane shell, timeline state, send pipeline, repoint
  hotkey.
- `client/components/Toolbar.tsx` — End-of-day action, drop quick-capture input.
- `AGENTS.md` / `SPEC.md` — status notes.

Vendored (patched in place):
- `client/lib/lexical-markdown/LexicalMarkdownEditor.tsx` — optional `onEnter`
  hook for the composer (D1).

---

## 7. Open questions (resolve before/while building)

- **End-of-day destination:** prompt for a folder each time (reuse
  `pickExportDir`) vs a persisted, configured daily-note folder. Leaning
  persisted (set once) since this is a routine daily action — needs a tiny
  settings store. First cut: prompt, like Export.
- **`LogEntry` delete:** confirmed **physical** for the first cut; `deletedAt`
  stays reserved for a later logical-delete switch (SPEC §8).
- **Keep the toolbar quick-capture input?** Recommended: remove it; the composer
  becomes the single capture surface (§5.10). Confirm before deleting the
  `onCreate` plumbing.
- **Timeline refresh granularity:** start with "refresh timeline whenever items
  refresh" (cheap, single-user); revisit with a `revision` delta only if it ever
  feels heavy (SPEC §4.4).
- **Daily-note format:** first cut is a flat, time-prefixed list (SPEC §8);
  richer grouping/threading deferred.
