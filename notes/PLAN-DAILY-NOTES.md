# Daily Notes — Implementation Plan

Add a **day-scoped, free-form Markdown document** ("daily notes") that lives
alongside the activity-log stream (SPEC §3.7) and, like it, is folded into the
end-of-day daily Markdown file and then cleared. The log is an append-only
timeline of discrete entries; the daily note is **one editable document** for
reflective, restructurable prose.

This is an additive feature on the activity-log shell (SPEC §5.10), the
working-set JSON (SPEC §6.2), and the daily-log export (SPEC §8). It follows the
phased style of [PLAN-UNIFIED-LOG.md](PLAN-UNIFIED-LOG.md) /
[PLAN-FILE-STORAGE.md](PLAN-FILE-STORAGE.md). The Japanese decision record is
[PLAN-DAILY-NOTES.ja.md](PLAN-DAILY-NOTES.ja.md).

> Revision (post-build): the renderer shape in §1.2 / §7.2 below — a *floating,
> collapsible overlay over the log* — was **dropped** after build in favor of a
> **full-page Daily notes view** (`DailyNotesPage`) that replaces the main column
> in Notes mode, like the Meeting notes page (SPEC §5.12) — the notes document on
> top, with the activity log + composer pinned at the bottom (mirroring
> MeetingPage's comment pane). The Rail Todo toggle is the way back. Persistence /
> IPC / export (Phases 1–3) are unchanged. The overlay-specific text below is kept
> for the historical record only.

> Baseline (current state): the main column is a two-column shell — a left icon
> `Rail` + a main column whose base is the always-present `ActivityLog`, over
> which the collapsible `BoardOverlay` (the TODO board) floats. A right
> `MeetingsPane` is always present. Persistence is schema 6
> (`{ schema, items, logs, meetings }`).

---

## 0. Motivation

The activity log is a **stream**: append-only, timestamped, good for reflexive
capture ("what happened, when"). It is a poor fit for writing up the day's
thoughts as **one document** you can restructure. Those are two different
cognitive modes (stream vs document), and forcing prose into the timeline (one
giant note bubble) is awkward.

Target: a **single day-scoped document** that shares the log's lifecycle (today
only; exported + cleared at end-of-day) but is edited as a whole. At EOD the
daily Markdown file becomes a true Obsidian-style daily note: **human prose
(the daily note) + the auto-generated sections** (Created / Completed / Meetings
/ Activity).

---

## 1. Target model

### 1.1 Data

One new **day-scoped string** in the working-set blob — no new domain type:

```jsonc
// data.json — schema 7
{
  "schema": 7,
  "items":    [ /* … */ ],
  "logs":     [ /* … */ ],
  "meetings": [ /* … */ ],
  "notes":    ""   // ← the day's free-form Markdown document (day-scoped)
}
```

- `notes` is a single Markdown string (Lexical-edited; `[[wikilink]]` works).
- Day-scoped like `logs` / `meetings`: it holds only the current day's document;
  end-of-day exports it into the daily file and clears it back to `""`.
- No headings or structure are imposed — it is free-form prose.

### 1.2 UI shape

The activity log stays the always-present full-height base of the main column.
The **board overlay slot** (the floating panel over the log, today the
`BoardOverlay`) gains a second occupant — the **daily-notes overlay** — and the
two are toggled from the Rail:

```
■ Todo mode (unchanged)                 ■ Notes mode
┌─Rail─┬──── main ────┬─Meet─┐          ┌─Rail─┬──── main ────┬─Meet─┐
│ [▣]* │ ╔ board (浮) ╗ │ …   │          │ [▣]  │ ╔ notes (浮) ╗ │ …   │
│ [✎]  │ ╚═══════════╝ │     │          │ [✎]* │ ╚═══════════╝ │     │
│      │  activity log  │     │          │      │  activity log  │     │
│      │  [composer]    │     │          │      │  [composer]    │     │
└──────┴───────────────┴─────┘          └──────┴───────────────┴─────┘
  * = selected toggle (Rail middle)
```

- **Rail toggle** (middle group): `Todo` / `Notes` icons; the selected one is
  highlighted. It chooses the log's "companion" overlay, not board on/off.
- **The notes overlay does NOT maximize.** Like the List-view board overlay it
  floats over the *top* of the log at a bounded height (`min(content, 70vh)`),
  so log entries stay visible **beneath** it — this is what makes the log
  referenceable while writing. Collapsing it (its own one-line handle) reveals
  the full log.
- In Notes mode the TODO board is simply not shown (its overlay is swapped out).
- The composer stays exposed below in both modes, so quick capture into the log
  (and the global focus-capture hotkey) keeps working while writing notes.
- `MeetingsPane` stays on the right in both modes (not collapsed).

Mode is **renderer state** (not persisted); it defaults to `todo` on launch.

---

## 2. Scope

In scope:

- A `notes: string` day-scoped field in the blob; schema bump **6 → 7**.
- `store.getDailyNotes()` / `saveDailyNotes(body)` (TodoService + MemoryStore
  parity); two `todaily:daily-notes-*` IPC channels (renderer-driven).
- End-of-day: export `notes` as lede prose into the daily Markdown file, then
  clear it alongside `logs` / `meetings`.
- Renderer: a Rail Todo/Notes toggle, a `DailyNotesOverlay` (mirrors
  `BoardOverlay`'s collapsible float, hosting a `MarkdownEditor`), and `App.tsx`
  wiring (mode state, load/save).

Out of scope (future):

- Multiple notes per day, templates, or imposed headings/sections.
- Persisting the selected mode, or restoring it across launches.
- In-app browsing of past days' notes (the daily file is the record).
- Two-way sync / reading the daily file back (stays one-way, SPEC §1).

---

## 3. Cross-cutting constraints

- **Main is the source of truth**: `notes` lives in the JSON blob; the renderer
  round-trips through `store`. Edits autosave (debounced) like a Wiki page; no
  `store-changed` broadcast (renderer-driven, like `log-*` / `meeting-*`).
- **Behavior parity across modes**: `MemoryStore` mirrors `TodoService` for the
  notes field + get/save + EOD clear.
- **Day-scoped**: `notes` holds only the current day; `endOfDay()` exports then
  clears it. `store-changed` after EOD re-syncs the renderer.
- **Reuse, don't fork**: the editor is the existing `MarkdownEditor`; the overlay
  reuses `BoardOverlay`'s float/collapse mechanics; the daily-log export gains
  one prose block, not a new file.
- Run Biome + `npm run typecheck` + `npm test` before each phase is "done".

---

## 4. Phase 1 — Persistence (schema 7)

### 4.1 `electron/main/store/fileStore.ts`

- `PersistedBlob` gains `notes: string`.
- `CURRENT_SCHEMA = 7`.
- `emptyBlob()` → `{ schema: 7, items: [], logs: [], meetings: [], notes: "" }`.
- `migrate()`: add **6 → 7** — backfill `notes: ""` (shape-only); existing cases
  pass `notes` through when present.
- Update `fileStore.test.ts`: empty-blob expectation (schema 7, `notes: ""`), the
  inline blob literals, and a 6→7 migration test (backfills `notes`).

### 4.2 `electron/main/store/service.ts`

- Hold `this.notes: string` (loaded from the blob in `open()`).
- `getDailyNotes(): string` → `this.notes`.
- `saveDailyNotes(body: string): string` → set `this.notes = body`, `persist()`,
  return the saved body.
- `clearDay()` (or the equivalent EOD clear): also reset `this.notes = ""`.
- `persist()` writes `notes` into the blob.
- `endOfDay()`: pass `this.notes` to the export (see Phase 3) before clearing.

### 4.3 `client/store/memoryStore.ts`

Mirror §4.2: a `notes` field, `getDailyNotes` / `saveDailyNotes`, and EOD clear.

---

## 5. Phase 2 — Store seam / IPC

- `client/store/types.ts` (`TodoStore`): add
  `getDailyNotes(): Promise<string>` and
  `saveDailyNotes(body: string): Promise<string>`.
- `electron/main/ipc.ts`: `ipcMain.handle` for `todaily:daily-notes-get`
  (→ `service.getDailyNotes()`) and `todaily:daily-notes-save`
  (`body` → `service.saveDailyNotes(body)`).
- `electron/preload/index.ts`: expose `dailyNotesGet()` / `dailyNotesSave(body)`
  on the `window.todaily` bridge.
- `client/store/ipcStore.ts`: implement the two methods over the bridge.
- These are **renderer-driven** (no `store-changed`); EOD already broadcasts and
  re-syncs (the renderer reloads `notes` in its post-EOD refresh).

| Channel                    | Payload | Returns  |
| -------------------------- | ------- | -------- |
| `todaily:daily-notes-get`  | —       | `string` |
| `todaily:daily-notes-save` | `body`  | `string` |

---

## 6. Phase 3 — Daily-log export

`electron/main/export/dailyLog.ts`:

- `exportDailyLog(...)` gains a `notes: string` parameter.
- After the `# YYYY-MM-DD` heading and **before** `## Created`, emit the trimmed
  `notes` as a prose block (verbatim Markdown) when non-empty; **omit it entirely
  when empty** (no heading, no placeholder) so an unused day's file stays clean.
- The rest (Created / Completed / Meetings / Activity) is unchanged.
- `service.endOfDay()` passes `this.notes`; clears it with `logs` / `meetings`.
- Update `dailyLog.test.ts`: the new parameter, prose emitted when present,
  omitted when empty.

Resulting file shape:

```md
# 2026-06-08

今日の所感をここに書く。<task の [[wikilink]]> も使える。

## Created
- …
## Completed
- …
## Meetings
- …
## Activity
- 14:32 …
```

---

## 7. Phase 4 — Renderer

### 7.1 `client/components/Rail.tsx`

- Add `mode: "todo" | "notes"` + `onMode(mode)` props.
- In the middle of the rail (between the brand and the bottom Settings/EOD
  group), render two toggle buttons — `Todo` (e.g. `ListChecks`) and `Notes`
  (e.g. `NotebookPen`), the selected one highlighted, icon + tooltip only.

### 7.2 `client/components/DailyNotesOverlay.tsx` (new)

- Mirror `BoardOverlay`'s collapsible-float chrome: a header with a collapse
  handle (collapsed → one-line `▼ Daily notes`), floating over the top of the log
  at `min(content, 70vh)` (NOT maximized), composer left exposed.
- Body: a single `MarkdownEditor` bound to the day's notes (`value` + debounced
  `onChange`), borderless, generous min-height.

### 7.3 `client/App.tsx`

- `mode` state (`"todo" | "notes"`, default `"todo"`).
- `dailyNotes` state (string); load via `store.getDailyNotes()` in the initial
  load and `refresh()` (so post-EOD re-sync clears it), like `timeline` /
  `meetings`.
- `saveDailyNotes(body)`: optimistic local set + `store.saveDailyNotes(body)`
  (debounced by the editor's `onChange`), toast on failure — same pattern as
  `saveWiki`.
- In the `ActivityLog` `overlay` slot, render `BoardOverlay` when `mode==="todo"`
  and `DailyNotesOverlay` when `mode==="notes"`.

---

## 8. Phase 5 — Tests

- `electron/main/store/fileStore.test.ts` → schema 7 empty blob; 6→7 migration
  backfills `notes`; `notes` round-trips.
- `electron/main/store/service.test.ts` → `getDailyNotes` / `saveDailyNotes`
  round-trip; `endOfDay` exports then clears `notes`.
- `client/store/memoryStore.test.ts` (or equivalent) → parity for the above.
- `electron/main/export/dailyLog.test.ts` → prose block emitted when `notes`
  present, omitted when empty; placement before `## Created`.

---

## 9. Migration & risks

- **Schema 6 → 7 is shape-only** (add `notes: ""`); no data loss. Older blobs
  without `notes` are backfilled on load.
- **No mode persistence**: mode is renderer state; a reload starts on Todo. Cheap
  to add later if wanted (settings or a small renderer-persisted flag).
- **Naming**: the blob field is `notes`; it is distinct from `Meeting.notes`
  (per-meeting) and an item's `wiki` / `detail`. Keep the daily-note APIs named
  `getDailyNotes` / `saveDailyNotes` to avoid ambiguity.
- **One-way export** holds: the daily file is never read back, so editing the
  exported file does not reflect into the next day's `notes` (SPEC §1).
- **Overlay real estate**: the notes overlay is bounded (not maximized) so the
  log stays visible beneath; if writing space feels cramped, a future tweak can
  make the height user-adjustable (out of scope here).

---

## 10. Definition of done

- A day-scoped `notes` document is editable from a Notes mode toggled on the
  Rail; the activity log stays visible/referenceable beneath the floating notes
  overlay, and the TODO board is hidden in that mode.
- Notes autosave (debounced) through the store; `MemoryStore` has parity.
- End-of-day writes `notes` as lede prose into the daily Markdown file (omitted
  when empty) and clears it with `logs` / `meetings`.
- Schema is 7; 6→7 migration backfills `notes`.
- Biome + typecheck + full vitest suite green.
