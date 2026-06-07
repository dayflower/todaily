# PLAN-FILE-STORAGE — Markdown file-tree persistence

Implementation plan for moving Todaily's persistence from a single `data.json`
blob to a **hybrid model**: a working-set JSON (active items + the day's events
and logs) plus a **human-/agent-readable Markdown file tree** (per-item notes,
an archived index, and the daily activity log).

This is the build plan. The decision record behind it is
[PLAN-FILE-STORAGE.ja.md](PLAN-FILE-STORAGE.ja.md); canonical spec is
[SPEC.md](SPEC.md); the Electron + JSON baseline this extends is
[PLAN-ELECTRON.ja.md](PLAN-ELECTRON.ja.md). Read the `.ja.md` memo first for the
rationale — this document does not re-argue it, it sequences the work.

---

## 0. Goals & non-goals

**Goal.** Keep the deliverable as a Markdown tree Obsidian / an AI agent can read,
while keeping the JSON small. Concretely:

- TODO items become **per-item Markdown** under a creation-month folder.
- **Archived items leave the JSON** (they can grow without bound); a lightweight
  `archived.md` index points at their files.
- The **full-field audit log is dropped**; only curated milestone events are
  produced, and they are **day-scoped** (cleared at end of day, like `logs`).

**Target tree** (root is user-configurable — see Phase 5):

```
<root>/
  daily/2026/06/07/20260607.md      # the day's activity log (logs + curated events)
  todo/
    2026/06/
      20260603T191242 Do the hard work.md
      20260607T113842 Planning convention.md
    archived.md                     # index of archived items (link + minimal info)
  wiki/                             # out of scope (deferred; long-form stays in item.wiki)
```

**Out of scope:** standalone `wiki/`, `daily/.../meetings/`, multi-level
sub-todos, and any read-back of *active* items from files (active truth stays in
JSON — files are a mirror). The **only** new two-way path is restoring an
archived item from its file (SPEC §1 one-way relaxed for archived only).

**Source-of-truth table** (unchanged from the memo, restated for the build):

| Lives in | Truth for | Holds |
|---|---|---|
| working-set JSON | active items | `items` (**active only**), today's `events`, today's `logs` |
| `todo/YYYY/MM/<created> <title>.md` | item content body | frontmatter + Detail / Wiki / Comments |
| `todo/archived.md` | archived index | per-archived **link + `archivedAt` + `title`** only |
| `daily/YYYY/MM/DD/YYYYMMDD.md` | the day's activity | logs + curated events (human note) |

An item's state is derived: present in JSON `items` → **active**; listed in
`archived.md` → **archived**. Per-item files never move between folders — they
are pinned to the creation month, so archive/restore is index-only (no `fs`
rename). This is the model's main win.

---

## Phasing overview

| Phase | Theme | Ships independently? |
|---|---|---|
| **1** | Curated-only events (drop the full audit log) | Yes — no file tree yet |
| **2** | Pure Item ↔ Markdown serialize/parse module | Yes — unit-tested in isolation |
| **3** | Vault layout + per-item file IO + `archived.md` index (main) | Internal |
| **4** | Schema 2 → 3 migration + new blob shape | Internal |
| **5** | End-of-day pipeline rewrite + vault-root setting | Yes — user-visible |
| **6** | Archived view & restore from files (renderer wiring) | Yes — user-visible |
| **7** | SPEC.md reconciliation | Docs |

Phase 1 is self-contained and should land first (it shrinks the surface every
later phase touches). Phases 2–6 are the file-tree work. Phase 7 trails.

---

## Phase 1 — Curated-only events

**Why.** The full-field audit log
([events.ts](../client/domain/events.ts)) is the JSON's main bloat source and is
**read by nothing**: `timeline()` only consumes the curated subset, and the
`events(itemId)` API is wired through every layer but called by no UI (tests
only). See the `.ja.md` memo's "why full events are unnecessary".

### 1.1 Replace `diffItem` with a curated generator

In [client/domain/events.ts](../client/domain/events.ts):

- Trim `ItemEventField` to `"created" | "deleted" | "status" | "horizon"`.
  Delete `ITEM_EVENT_FIELDS`, `DiffField`, `tag_added`, `tag_removed`, and the
  per-field diff loop.
- Replace `diffItem(prev, next, at)` with `curatedEvents(prev, next, at)` that
  emits **only** milestone events, computable at the mutation point with no full
  diff:
  - `prev == null && next` → one `created`, **carrying the title** in
    `newValue` (today it is `null`).
  - `prev && next == null` → one `deleted`, **carrying the title** in `oldValue`.
  - both present → emit `status` **iff** `next.status === "done" && prev.status
    !== "done"`; emit `horizon` **iff** `next.horizon === "archived" &&
    prev.horizon !== "archived"`. Nothing else.
- Keep `ItemEvent` shape (`id`, `itemId`, `field`, `oldValue`, `newValue`, `at`)
  and the monotonic `seedEventId` / `nextEventId` machinery as-is.

### 1.2 Make `makeTitleLookup` self-contained

In [client/domain/timeline.ts](../client/domain/timeline.ts), `makeTitleLookup`
currently falls back to the most recent `title` event for deleted items — those
events no longer exist. Rewrite it to read the title off the `created` /
`deleted` events themselves (`newValue` / `oldValue`). `isCuratedEvent` and
`eventToText` already switch only on `created` / `deleted` / `status==="done"` /
`horizon==="archived"`, so they need no change beyond dropping the dead `title`
default comments.

### 1.3 Remove the `events(itemId)` API end-to-end

Delete the audit-read channel from every layer:

- `events()` from `TodoStore` ([client/store/types.ts](../client/store/types.ts))
  and the `TodaiilyBridge` contract ([ipcBridge.ts](../client/store/ipcBridge.ts)).
- `events()` impls in [service.ts](../electron/main/store/service.ts),
  [memoryStore.ts](../client/store/memoryStore.ts),
  [ipcStore.ts](../client/store/ipcStore.ts).
- The `todaily:events` handler in [ipc.ts](../electron/main/ipc.ts) and the
  bridge entry in [preload/index.ts](../electron/preload/index.ts).
- Update [events.test.ts] and any timeline tests that assert tag/field events.

### 1.4 Day-scope events; clear at EOD

`events[]` becomes day-scoped like `logs[]`. The actual clear lands with the EOD
rewrite (Phase 5), but rename intent now: `buildTimeline`'s day filter on events
becomes a safety net rather than the primary scoper. No code change required in
this phase beyond a comment, but note it so Phase 5 clears `events` alongside
`logs`.

**Acceptance:** `npm run typecheck` + `npm test` green; `grep -r "todaily:events\|tag_added\|ITEM_EVENT_FIELDS\|diffItem"` returns only renamed `curatedEvents` call sites; timeline output unchanged for created/done/archived/deleted.

---

## Phase 2 — Item ↔ Markdown (pure module)

New pure-TS module **`client/domain/itemMarkdown.ts`** (shared bundle, no Node /
DOM — so it is unit-tested without Electron, mirroring `events.ts` /
`timeline.ts`). Two functions:

- `serializeItem(item: Item): string` — frontmatter + body.
- `parseItem(md: string): Item` — the inverse (used only on restore, Phase 6).

**Format** (per the memo §4; `id` is authoritative, filename is convenience):

```markdown
---
id: <hqid7>
title: Do the hard work
status: doing
horizon: today
size: M
starred: false
tags: [foo, bar]
parentId: null
createdAt: 2026-06-03T19:12:42+09:00
updatedAt: 2026-06-07T11:38:42+09:00
archivedAt: null
---

## Detail

<item.detail>

## Wiki

<item.wiki>

## Comments

- <comment.createdAt> <comment.body>
```

### Decisions to settle in this phase

- **Frontmatter encoding.** Fields are a fixed, scalar-plus-string-array set, so
  hand-roll a minimal emitter/parser rather than add a YAML dependency (keeps the
  no-dep, pure-TS discipline). Must handle: `null` (literal, not `"null"`),
  booleans, `size` being `null`, `tags` as `[a, b]` with values escaped/quoted
  when they contain `,` `]` or whitespace, and titles with `:` / quotes.
  Round-trip tests are the contract.
- **Comments round-trip.** Settle the `## Comments` line grammar:
  `- <ISO createdAt> <body>` with multi-line bodies indented under the bullet
  (same continuation rule as [dailyLog.ts](../electron/main/export/dailyLog.ts)).
  Comment `id` is *not* serialized → on restore, mint fresh ids (acceptable; ids
  are opaque and comments are rarely cross-referenced). Document this lossiness.
- **Timezone.** `createdAt`/`updatedAt`/`archivedAt` are stored as the existing
  ISO-8601 (UTC `Z`) strings verbatim — no reformatting. Local time is only used
  for *path* day-keys (Phase 3), matching `localDayKey` in
  [timeline.ts](../client/domain/timeline.ts).

**Acceptance:** `serializeItem` then `parseItem` is identity for a representative
item set (empty detail/wiki, multi-line detail, tags with special chars, `size:
null`, `parentId` set, archived item) **modulo comment ids**. New
`itemMarkdown.test.ts`.

---

## Phase 3 — Vault layout, per-item file IO, archived index (main)

All filesystem-touching, so main-process only.

### 3.1 Vault path resolver — `electron/main/store/vault.ts`

A small object that, given a root dir, resolves:

- `itemPath(item)` → `<root>/todo/<YYYY>/<MM>/<created-localday>T<HHMMSS> <slug>.md`
  where the timestamp is `item.createdAt` in **local** time and `<slug>` is the
  title with `/`, control chars, and other path-illegal characters replaced
  (best-effort human label; `id` in frontmatter is the real identity).
- `archivedIndexPath()` → `<root>/todo/archived.md`.
- `dailyPath(day)` → `<root>/daily/<YYYY>/<MM>/<DD>/<YYYYMMDD>.md` (local day).

Filename collisions (same-second creates) and title renames are tolerated: the
**`id` frontmatter is canonical**. On a title change the old file is renamed
best-effort; if rename fails, the stale-named file still resolves by `id` on
read. Keep an explicit `findItemFileById(id)` that scans the month folder by
frontmatter `id` when the slug no longer matches.

### 3.2 Per-item file IO — `electron/main/store/itemFiles.ts`

- `writeItemFile(vault, item)` — `mkdir -p` the month folder, render via
  `serializeItem` (Phase 2), atomic write (reuse the temp-file + rename pattern
  from [fileStore.ts](../electron/main/store/fileStore.ts) — extract it to a
  shared `atomicWrite` helper). On title change, rename the old slug file first.
- `readItemFile(vault, id)` — locate by id, read, `parseItem` → `Item`.

### 3.3 Archived index — `electron/main/store/archivedIndex.ts`

`archived.md` is an **index only** (link + minimal info — *not* full content).
Per the memo §3 decision 1, rows hold **`archivedAt`, `title`, relative file
path** and **exclude** frozen `status` / `size` / `tags` (retired meta; openable
in the file). Newest-archived first.

- Row grammar (settle here): `- <archivedAt> [<title>](<relative-path>)`.
- `appendArchived(vault, item)` — prepend a row (newest-first).
- `readArchivedIndex(vault)` → `ArchivedRef[]` (`{ id, title, archivedAt, path }`).
  `id` is recovered by reading the linked file's frontmatter, or encoded in the
  link — decide: encode `id` in the row to avoid a read-per-row on list. Proposed
  row: `- <archivedAt> [<title>](<relative-path>) <!-- <id> -->`.
- `removeArchived(vault, id)` — drop the row (used by restore).

**Acceptance:** round-trip unit tests for `archivedIndex` (append → read →
remove) against a temp dir; `itemFiles` write→read identity test.

---

## Phase 4 — Schema 2 → 3 migration & new blob shape

### 4.1 Blob shape

In [fileStore.ts](../electron/main/store/fileStore.ts), bump `CURRENT_SCHEMA` to
`3`. Shape is unchanged structurally (`{ schema, items, events, logs }`) but the
**invariant changes**: `items` is **active only**; `events` / `logs` are
**today only**. `fileStore.migrate` handles the *byte/shape* side: a schema-1
file backfills `logs: []` (existing 1→2 step), and a schema-2 file passes through
**without** relocating data — relocation needs the vault, which `fileStore` has
no handle on.

### 4.2 Semantic 2 → 3 relocation (service, vault-aware)

The data move lives in `TodoService.open` (or a dedicated
`migrateArchivedOut(blob, vault)`), because it writes into the file tree:

```
if blob.schema < 3 (i.e. still has archived items inline):
  for each item where horizon === "archived":
    writeItemFile(vault, item)        # Phase 3.2 — body lands in the tree
    appendArchived(vault, item)       # Phase 3.3 — index row
  blob.items = blob.items.filter(active)
  blob.schema = 3
  persist()                            # one-shot; next boot sees schema 3, no archived inline
```

This is idempotent by construction: after persist, `items` holds no archived
rows and `schema === 3`, so the branch never re-runs. Guard against
double-append by checking the index for the `id` first (cheap insurance).

**Acceptance:** a fixture `data.json` (schema 2, mixed active/archived) opens,
produces per-item files + `archived.md` rows for every archived item, drops them
from JSON, and re-opening is a no-op. New `service.migration.test.ts`.

---

## Phase 5 — End-of-day pipeline & vault-root setting

### 5.1 Vault root setting

Today the daily export pops a folder picker every EOD
([ipc.ts](../electron/main/ipc.ts) `pickExportDir`); per-item files and
`archived.md` need a **stable** root, so introduce a persisted vault root.

- Default: `<userData>/vault` (created on first run). Resolve it in
  [electron/main/index.ts](../electron/main/index.ts) next to `data.json` and
  pass the `vault` into `TodoService.open` / `registerIpc`.
- Settings UI (minimal): a "Vault folder" row with a folder picker, persisted in
  a tiny `settings.json` under `userData` (separate from `data.json`). New IPC
  `todaily:get-settings` / `todaily:set-vault-root`. Changing the root does **not**
  move existing files (first cut) — document that; a migrate-on-change is a later
  nicety.
- Replace `pickExportDir` usage in the EOD handler with the configured root.

### 5.2 Single End-of-day in the service

Today EOD is split: `endOfDay()` (export daily log + clear logs) in
[service.ts](../electron/main/store/service.ts) and a separate `archiveDone()`
the renderer calls afterwards ([App.tsx](../client/App.tsx) `endOfDay` callback).
Collapse into one `service.endOfDay(vault)`:

```
1. Mirror to per-item files: every item changed today
   (updatedAt is today, OR referenced by today's events) PLUS every done item
   about to be archived (regardless of change) → writeItemFile(vault, item).
2. Write daily/YYYY/MM/DD/YYYYMMDD.md from the day's timeline (logs + curated
   events) — reuse exportDailyLog, repointed at vault.dailyPath(day).
3. Archive done items: for each active done item → appendArchived(vault, item)
   then drop it from `items` (NO horizon mutation needed — archive is now
   index-only; archivedAt is stamped on the written file/row).
4. Clear today's `logs` AND `events` from the blob; persist.
```

- "Changed today" detection: `updatedAt` local-day === today, or the item's id
  appears in today's `events`. Step 1 force-writes done items even if unchanged
  so their file isn't stale before archiving (memo §3 decision 4).
- `exportDailyLog` ([dailyLog.ts](../electron/main/export/dailyLog.ts)) keeps its
  logic; only the path convention changes (`<dir>/YYYY-MM-DD.md` →
  `vault.dailyPath`). Pass the resolved path in rather than a bare `dir`.
- Extend `ExportSummary` ([types.ts](../client/store/types.ts)) with
  `archivedCount` and `itemFileCount` for the toast.

### 5.3 Renderer simplification

- `App.tsx`'s `endOfDay` callback no longer calls `archiveDone()` separately —
  one `store.endOfDay()` does it all; keep the `refresh()` + toast.
- **Remove the now-dead `archiveDone()`** from `TodoClient`, `TodaiilyBridge`,
  preload, `ipc.ts` (`todaily:archive-done`), and both store impls — archiving
  only happens via EOD now. (If a standalone "archive done" is still wanted later,
  re-add as a thin wrapper over the same service path.)

**Acceptance:** running EOD writes the daily file under `vault/daily/...`, writes
/ refreshes per-item files for changed + done items, appends archived rows, drops
archived items from JSON, and clears the day's logs + events. Service unit test
against a temp vault asserts all four steps.

---

## Phase 6 — Archived view & restore from files

Archived items no longer live in `items`, so the read-only Archived view (§5.9)
and restore need new data sources.

### 6.1 New store surface

Add to `TodoStore` / `TodaiilyBridge` / preload / `ipc.ts` / all impls:

- `archivedRefs(): Promise<ArchivedRef[]>` — reads `archived.md`
  (`readArchivedIndex`). `local` / `memory` return `[]` (no vault).
- `getArchived(id): Promise<Item | null>` — `readItemFile` → parse, for the
  read-only DetailPage of an archived item.
- `restore(id): Promise<Item>` — `removeArchived(id)` + `readItemFile(id)` →
  push back into JSON `items` with a fresh active horizon (decision below),
  clearing `archivedAt`; broadcast `store-changed`.

### 6.2 Restore-horizon decision

The pre-archive horizon isn't preserved (archive overwrites it). **Decision:
restore to `someday`** (a neutral active horizon the user re-triages), keep
`status` as-is, clear `archivedAt`. Flag for review — alternative is persisting
the pre-archive horizon in the archived row to restore exactly.

### 6.3 Renderer wiring

- [App.tsx](../client/App.tsx): the archived list state comes from
  `store.archivedRefs()` (loaded when entering the Archived view), not from
  `archivedItems(items)`. Restore calls `store.restore(id)` then `refresh()`.
  Remove the old `patch(id, { horizon: "archived" })` restore/archive paths from
  the archived flow (archiving is EOD-only now; per-row archive UI, if any, is
  dropped).
- [ArchivedView.tsx](../client/components/ArchivedView.tsx): render from
  `ArchivedRef` rows (`archivedAt`, `title`, link). Frozen `status` / `size` /
  `tags` are **not** shown (memo §3 decision 1) — drop those columns/pills.
- DetailPage for an archived item: fetch via `getArchived(id)` (read-only, as it
  already is for `horizon === "archived"`).
- `archivedItems` selector in [selectors.ts](../client/domain/selectors.ts)
  becomes unused for the live board → remove or repurpose.

**Acceptance:** archive an item via EOD → it disappears from the board, appears
in Archived (from the index), opens read-only from its file, and Restore brings
it back to the board (Someday) and removes its index row.

---

## Phase 7 — SPEC.md reconciliation

Fold the built behavior into the canonical spec (memo §7):

- **§1** — relax the one-way non-goal for the **archived restore** path only.
- **§3.5** — "full-field audit log" → **curated milestones only, day-scoped**.
- **§5.9** — Archived list sourced from `archived.md`; frozen meta hidden.
- **§6.2** — schema **3**; `items` = active only; `events` / `logs` = today only.
- **§6.3** — `todaily:events` and `todaily:archive-done` channels removed; add
  `todaily:archived-refs` / `todaily:get-archived` / `todaily:restore` /
  settings channels.
- **§8** — daily path convention `daily/YYYY/MM/DD/YYYYMMDD.md`; vault-root
  setting; per-item Markdown format.

Also update [AGENTS.md](../AGENTS.md)'s "Current state" notes once Phases 1–6
land.

---

## Cross-cutting concerns

- **Atomicity.** Per-item writes, the index append, and the daily-log write reuse
  the temp-file + `rename` pattern from `fileStore`. Extract a shared
  `atomicWrite(path, data)` so every writer is crash-safe.
- **Partial-failure during EOD.** EOD touches many files then mutates JSON. Order
  matters: write all files and the index **before** dropping items from JSON and
  clearing logs/events, so a crash mid-EOD leaves data recoverable from JSON (the
  worst case re-runs EOD). Do not clear logs/events until the daily file is
  durably written.
- **JSON-loss recovery.** Active per-item files are the last-EOD mirror, so if
  `data.json` is lost, active items are recoverable up to the last EOD (the day's
  edits are lost). JSON stays authoritative for active.
- **Parity across modes.** `memory` / `local` have no vault: `archivedRefs` →
  `[]`, `getArchived` → `null`, `restore`/file writes are no-ops, `endOfDay`
  still clears the day's logs + events and returns `null`. Keep the pure modules
  (`itemMarkdown`, `timeline`, `curatedEvents`) the single shared logic.

## Open decisions (resolve as the phase lands)

- Frontmatter encoder: hand-rolled (proposed) vs. a tiny YAML dep — settle in P2.
- Comment-id lossiness on restore (proposed: mint fresh) — confirm in P2.
- `archived.md` row grammar incl. how `id` is embedded — settle in P3.
- Restore-horizon target (proposed: `someday`) — confirm in P6.
- Vault root default + whether changing it migrates existing files — P5.

## Suggested test additions

- `itemMarkdown.test.ts` — serialize/parse round-trip (P2).
- `archivedIndex.test.ts`, `itemFiles.test.ts` — temp-dir IO round-trips (P3).
- `service.migration.test.ts` — schema 2→3 relocation, idempotent (P4).
- `service.endOfDay.test.ts` — four-step pipeline against a temp vault (P5).
- Update `events.test.ts` / timeline tests for curated-only (P1).
