# Unified Activity Log — Implementation Plan

Collapse the three overlapping "things that show up in the timeline" — user
notes (`logs[]`), curated item milestones (`events[]` / `ItemEvent`), and the
just-added meeting-completion derivation — into **one persisted, append-only log
of entries**. Each entry is either a **user** line (typed, editable) or a
**system** line (generated, immutable, read-only). They live in a single array
and are rendered differently, but stored and ordered the same way.

This is a refactor of the activity-log core (SPEC §3.5, §3.7, §5.10) and the
file-tree persistence (PLAN-FILE-STORAGE §3.x). It follows the phased style of
[PLAN-ACTIVITY.md](PLAN-ACTIVITY.md) / [PLAN-ELECTRON.md](PLAN-ELECTRON.md).

> Baseline (current local state, partly uncommitted): the right-pane **Meetings**
> feature exists (`Meeting` entity, day-scoped `meetings[]`, schema 4, the
> `#/meeting/:id` minutes page). Meeting completion currently surfaces in the
> timeline by **deriving** a `meeting-event` from `Meeting.completedAt` inside
> `buildTimeline`. That derivation is replaced by this plan (a completion appends
> a real system log entry instead).

---

## 0. Motivation

Today three streams feed the timeline:

| Source | Type | Persisted | Nature |
|---|---|---|---|
| user note | `LogEntry` (`logs[]`) | yes | editable / deletable |
| item milestone | `ItemEvent` (`events[]`) | yes | system, read-only, **item-coupled** (`itemId` / `field`) |
| meeting completion | *(none — derived from `Meeting.completedAt`)* | no | a projection of state, so it vanishes when unchecked |

Problems:

- Adding a new system activity means either bolting onto `ItemEvent` (whose
  `itemId` / `field` shape is item-specific) or adding **yet another per-feature
  array** (`meetingEvents[]`, …). Neither scales.
- The meeting derivation is not append-only: unchecking the box erases the
  record, because it is a projection of current state, not an event.

Target: **one general log**. A user line and a system line are equivalent
members of the same array; the only differences are presentation and
editability. Any future feature records a system activity by appending one
entry — no new array, no new wiring.

---

## 1. Target model

A single discriminated-union entry, stored in one array `logs[]`:

```ts
// client/domain/types.ts

// A click target for a system line — feature-agnostic (resolved by `kind`).
export interface LogLink {
  kind: "item" | "meeting"; // extend as features are added
  id: string;
}

// Namespaced machine category, so consumers (e.g. the daily-log Created/
// Completed sections) can filter without parsing `message`.
export type LogType =
  | "item.created"
  | "item.done"
  | "item.archived"
  | "item.deleted"
  | "meeting.done";
// (string-typed at the boundary so new features add values without a central edit)

export interface UserLogEntry {
  kind: "user";
  id: string;            // hqid7 newString()
  createdAt: string;     // ISO 8601
  body: string;          // Markdown (Lexical-edited)
  editedAt: string | null;
  deletedAt: string | null; // reserved (physical delete for the first cut)
}

export interface SystemLogEntry {
  kind: "system";
  id: string;            // hqid7 newString()
  createdAt: string;     // ISO 8601 — when it happened
  type: LogType;         // machine category
  message: string;       // pre-rendered human line ("Completed meeting 'Standup'")
  link: LogLink | null;  // where a click navigates
  subjectTitle: string | null; // subject's title at event time (deleted-subject fallback)
}

export type LogEntry = UserLogEntry | SystemLogEntry;
```

Key properties:

- **One persisted array** `logs[]` holds both kinds. `events[]` is removed from
  the blob.
- **Ordering**: ascending by `createdAt`; ties keep array (insertion) order via a
  stable sort. Because everything is in one append-ordered array, the old
  monotonic numeric `ItemEvent.id` + `seedEventId` machinery is **deleted** — no
  longer needed for deterministic tie-breaking.
- **System lines are immutable**: never edited, never removed by `editLog` /
  `removeLog` (those guard `kind === "user"`). They survive the subject being
  changed or deleted (the entry is its own record), which is exactly the
  append-only behavior we want for meeting completion.
- **`message` is rendered at emit time** (the wording that `eventToText` /
  `meetingEventToText` produce today moves to the emit side), so the timeline
  and the renderer stay dumb.
- **`type` + `subjectTitle` + `link`** carry the structure the daily-log
  sections and deleted-item title resolution need (today supplied by
  `ItemEvent.field` and `makeTitleLookup`).

`TimelineEntry` (the old merged-view union) is **removed**: `store.timeline()`
now returns `LogEntry[]` directly (the day-filtered, sorted union). The renderer
switches on `entry.kind` (`"user"` vs `"system"`).

---

## 2. Scope

In scope:

- The union `LogEntry` model above; drop `ItemEvent`, `events[]`, `TimelineEntry`,
  `seedEventId`, and the meeting-completion derivation.
- A general emit path: a `curatedSystemEntries(prev, next, at)` (replacing
  `curatedEvents`) that returns `SystemLogEntry[]` for item create/done/archive/
  delete, plus a meeting-completion entry factory.
- Schema bump **4 → 5**: blob becomes `{ schema, items, logs, meetings }`
  (no `events`).
- Rewire `buildTimeline`, the daily-log export, the store/IPC seam, `App.tsx`,
  and `ActivityLog.tsx`.
- Meeting completion becomes **append-once, append-only** (guarded by
  `Meeting.completedAt`).

Out of scope (unchanged / future):

- The visual design of the timeline beyond the user/system split.
- In-app browsing of past days, threading, the `local` demo.
- Two-way file sync. The daily Markdown export stays one-way.
- A full audit log: only the curated milestones surface, as today.

---

## 3. Cross-cutting constraints

- **Pure-TS domain discipline**: the entry types, the emit factories, the
  message wording, and `buildTimeline` live in `client/domain/` and are
  unit-tested without React/Electron. Both renderer and main import them.
- **Main is the single source of truth**: `logs[]` lives in the JSON blob; the
  renderer round-trips through `store`. System entries are appended **in the
  store** (main `TodoService` + `MemoryStore` parity), at the mutation point.
- **Behavior parity across modes**: `MemoryStore` and `TodoService` run the same
  `curatedSystemEntries`, like they share `curatedEvents` today.
- **Day-scoped**: `logs[]` (both kinds) and `meetings[]` hold only the current
  day's data; end-of-day exports then clears them. The `buildTimeline` day
  filter stays a safety net.
- Run Biome + `npm run typecheck` + `npm test` before each phase is "done".

---

## 4. Phase 1 — Domain core

No persistence/UI yet; land the shared, testable types and logic.

### 4.1 `client/domain/types.ts`

- Add `LogLink`, `LogType`, `UserLogEntry`, `SystemLogEntry`, `LogEntry` (§1).
- Remove `TimelineEntry`.
- `Meeting`: keep `done` and `completedAt`. `completedAt` is **repurposed** as
  the append-once idempotency guard (set on first completion, never cleared,
  still informative); it no longer drives any derived timeline entry.

### 4.2 `client/domain/events.ts` → emit factories

- Drop `ItemEvent`, `ItemEventField`, `seedEventId`, `nextEventId`,
  `lastEventId`.
- Replace `curatedEvents(prev, next, at)` with
  `curatedSystemEntries(prev, next, at): SystemLogEntry[]`, minting `id` via
  `newString()` and producing **pre-rendered** entries:
  - `prev null, next present` → `item.created`, message `Created '<title>'`,
    `link {item,id}`, `subjectTitle <title>`.
  - `prev present, next null` → `item.deleted`, message `Deleted '<title>'`,
    `link {item,id}` (the item is gone, but the link/id are still recorded),
    `subjectTitle <title>`.
  - both present, `→ done` → `item.done`, `Marked '<title>' as Done`.
  - both present, `→ archived` → `item.archived`, `Archived '<title>'`.
- Add `meetingDoneEntry(meeting, at): SystemLogEntry` →
  `type "meeting.done"`, message `Completed meeting '<title>'`,
  `link {meeting,id}`, `subjectTitle <title>`.
- This module now imports `newString` (it mints ids) — still pure TS.

### 4.3 `client/domain/timeline.ts`

- `buildTimeline(logs: LogEntry[], opts?: { day?: Date }): LogEntry[]` — filter
  to the local calendar day and sort (ascending `createdAt`, stable). No merge,
  no `events`, no `meetings`, no title lookup.
- Remove `isCuratedEvent`, `eventToText`, `meetingEventToText`,
  `makeTitleLookup`. (The wording lives in the emit factories now; the daily-log
  derivation reads `type`/`subjectTitle`/`link` directly.)
- Keep `localDayKey` (used by the day filter; the daily-log module keeps its own
  copy, as today).

---

## 5. Phase 2 — Persistence (schema 5)

### 5.1 `electron/main/store/fileStore.ts`

- `PersistedBlob = { schema; items: Item[]; logs: LogEntry[]; meetings: Meeting[] }`
  — **`events` removed**.
- `CURRENT_SCHEMA = 5`.
- `emptyBlob()` → `{ schema: 5, items: [], logs: [], meetings: [] }`.
- `migrate()`:
  - cases 1–3: unchanged in spirit, but they now also normalize toward the union
    (carry `logs` as-is; they will be tagged in the 4→5 step). Keep them stopping
    at schema 2 so `TodoService` still runs the archived-out relocation.
  - **new 4 → 5**: this is the union jump. Shape-only normalization done here
    cannot render messages (needs no items, and the old day-scoped `events[]` are
    ephemeral + pre-release), so:
    - tag every existing `logs[]` entry as `kind: "user"` (backfill
      `kind`/`editedAt`/`deletedAt` if absent),
    - **drop `events[]`** (old `ItemEvent`s are today-only and discarded — an
      accepted, documented loss for unreleased schema-4 data),
    - keep `meetings` as-is.
  - `case CURRENT_SCHEMA` passes through.
- Update `fileStore.test.ts`: empty-blob expectation (schema 5, no `events`), the
  inline blob literals, and add a 4→5 migration test (user-tagging + `events`
  dropped).

### 5.2 `electron/main/store/service.ts`

- Replace `this.log: ItemEvent[]` with a single `this.logs: LogEntry[]` (the
  union). Drop the separate event array and the `seedEventId` call in `open()`.
- `create` / `update` / `remove`: append `curatedSystemEntries(prev, next, at)`
  to `this.logs` (instead of pushing `ItemEvent`s into `this.log`).
- `appendLog(body)`: pushes a `UserLogEntry`.
- `editLog(id, body)` / `removeLog(id)`: operate only on `kind === "user"`
  entries (ignore/throw on a system id — they are immutable).
- `updateMeeting`: on `done` false→true **and** `completedAt == null`, set
  `completedAt = at` **and** append `meetingDoneEntry(next, at)` to `this.logs`.
  Never clear `completedAt`; never append twice (append-once). Unchecking and
  re-checking do not touch the log.
- `timeline()` → `buildTimeline(this.logs, { day })`.
- `clearDay()` → clears `this.logs` and `this.meetings` (both day-scoped);
  `persist()` writes `{ schema, items, logs, meetings }`.
- `endOfDay()`: the daily export call loses its `events` argument (see §6).

### 5.3 `client/store/memoryStore.ts`

Mirror §5.2 exactly (single `logs` union, `curatedSystemEntries`,
`updateMeeting` append-once, `editLog`/`removeLog` user-only, `endOfDay` clears
`logs` + `meetings`).

---

## 6. Phase 3 — Daily-log export

`electron/main/export/dailyLog.ts`:

- Signature drops `events`:
  `exportDailyLog(logs, items, meetings, filePath, linkTarget, meetingLinkTarget, day)`.
- **Created / Completed** sections: filter `logs` for `kind === "system"` with
  `type === "item.created"` / `"item.done"`; for each, resolve the wikilink from
  the live item by `link.id` (→ `[[stem|title]]`), falling back to
  `subjectTitle` (the deleted-same-day case) — replacing today's `itemRows` over
  `ItemEvent`.
- **Meetings** section: unchanged (lists `meetings[]` as wikilinks to their
  files).
- **Activity** section: `buildTimeline(logs, { day })`, then render each entry —
  `kind === "user"` as the note bullet (multi-line indented), `kind === "system"`
  as `- HH:MM ✓ <message>`.
- Update `dailyLog.test.ts` for the new signature and the system-entry-driven
  sections.

---

## 7. Phase 4 — Store seam / IPC types

No new channels. Type updates only:

- `client/store/types.ts`, `client/store/ipcBridge.ts`, `client/store/ipcStore.ts`,
  `electron/preload/index.ts`: `timeline()` returns `LogEntry[]`; re-export
  `LogEntry` (and `SystemLogEntry` / `UserLogEntry` as needed). Drop `ItemEvent`
  / `TimelineEntry` re-exports.
- `appendLog` / `editLog` / `removeLog` signatures unchanged.
- Meeting channels (`meetings-list/add/update/remove`, `meeting-get`) unchanged.

---

## 8. Phase 5 — Renderer

### 8.1 `client/components/ActivityLog.tsx`

- `timeline: LogEntry[]`. Switch on `entry.kind`:
  - `"user"` → the editable `LogBubble` (edit/delete as today).
  - `"system"` → a read-only italic line showing `entry.message`; clicking
    resolves `entry.link`: `{kind:"item"}` → `onOpenItem(id)`,
    `{kind:"meeting"}` → `onOpenMeeting(id)`, `null` → not clickable.
- Keep `onOpenItem` + `onOpenMeeting` props (the link's `kind` picks).

### 8.2 `client/App.tsx`

- `timeline` state typed `LogEntry[]`.
- Meeting completion still flows through `toggleMeetingDone` → `store.updateMeeting`
  (the store appends the system entry), then `refreshTimeline()` to surface it.
- Item mutations already call `refreshTimeline()`; unchanged.

---

## 9. Phase 6 — Tests

- `client/domain/events.test.ts` → rewrite for `curatedSystemEntries` (asserts
  `type` / `message` / `link` / `subjectTitle` per transition) + `meetingDoneEntry`.
- `client/domain/timeline.test.ts` → `buildTimeline(logs, {day})` over the union:
  day filter, ascending+stable order, user/system interleaving.
- `electron/main/store/fileStore.test.ts` → schema 5 empty blob, 4→5 migration
  (user-tagging, `events` dropped), `logs` round-trip with both kinds.
- `electron/main/store/service.test.ts` / `service.meetings.test.ts` →
  create/done/etc. append system entries; `updateMeeting` append-once
  (check → one entry; uncheck → entry stays, `completedAt` stays; re-check → no
  new entry); `editLog`/`removeLog` reject system entries.
- `electron/main/export/dailyLog.test.ts` → new signature; sections derived from
  system entries.

---

## 10. Migration & risks

- **Discarding old `events[]`**: schema-4 is unreleased and `events[]` is
  day-scoped (cleared every end-of-day), so dropping it on 4→5 has no real-world
  data loss. Documented in `migrate()`.
- **`completedAt` dual role**: it stays as a field (informational + append-once
  guard) but no longer feeds the timeline. A meeting completed *before* this
  change (already `completedAt`-set, pre-release) won't have a system entry —
  acceptable for unreleased data.
- **Loss of the numeric event ordinal**: tie-breaking now relies on array
  insertion order + a stable sort. Since all entries share one append-ordered
  array, this is strictly more correct than the old cross-array merge.
- **Subject deletion**: a system entry survives its subject (item/meeting) being
  deleted; its link may then dangle. The renderer must tolerate a click that
  resolves to a missing subject (item detail / meeting page already handle a
  not-found id gracefully).
- **`subjectTitle` staleness**: the message + `subjectTitle` are snapshots at
  emit time; a later rename is intentionally *not* reflected (the log records
  what happened then).

---

## 11. Definition of done

- One persisted `logs[]` union; `events[]`, `ItemEvent`, `TimelineEntry`,
  `seedEventId`, and the meeting derivation are gone.
- Checking a meeting records an immutable system line that survives unchecking
  and deletion; item milestones record the same way.
- Daily-log Created/Completed/Meetings/Activity all reproduce today's output,
  sourced from the unified log.
- A new feature can record a system activity with a single
  `appendSystem({ type, message, link, subjectTitle })`-shaped entry — no new
  array, no new channel.
- Biome + typecheck + full vitest suite green.
