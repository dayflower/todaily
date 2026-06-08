# Working Day (session) — Implementation Plan

Make the **working day** an explicit, persisted concept. Today, end-of-day (EOD)
implicitly targets "the instant the button was pressed" (`new Date()` inside
[service.ts](../electron/main/store/service.ts) `endOfDay`), and both
[timeline.ts](../client/domain/timeline.ts) `buildTimeline` and
[dailyLog.ts](../electron/main/export/dailyLog.ts) filter `logs` by the **local
calendar day**. The fix: persist a single `sessionStartedAt`, derive the working
day from it, and **drop the calendar-day filter** (the blob already holds exactly
one session's worth of `logs`, so the filter is dead weight that actively loses
data across midnight).

This is an additive feature on the working-set JSON
([fileStore.ts](../electron/main/store/fileStore.ts)), the EOD pipeline
([service.ts](../electron/main/store/service.ts) `endOfDay`), the daily-log
export ([dailyLog.ts](../electron/main/export/dailyLog.ts)), and the activity-log
shell ([App.tsx](../client/App.tsx) / [ActivityLog.tsx](../client/components/ActivityLog.tsx)).
It follows the phased style of [PLAN-DAILY-NOTES.md](PLAN-DAILY-NOTES.md) /
[PLAN-UNIFIED-LOG.md](PLAN-UNIFIED-LOG.md). The Japanese decision record is
[PLAN-WORKDAY.ja.md](PLAN-WORKDAY.ja.md).

> No schema bump, no migration. [fileStore.ts](../electron/main/store/fileStore.ts)
> already declares "the latest shape is the only truth" — the blob carries **no
> `schema` field**. `sessionStartedAt` is added to `emptyBlob()` and defended with
> `?? null` on load; existing data is recreated, not migrated. (UI strings stay
> **English** per AGENTS.md — the Japanese phrasings in the decision record are
> intent, not literal copy.)

---

## 1. The bug being fixed

Concretely, the data-loss path today:

1. Accumulate activity on 6/9 (every `logs[].createdAt` is 6/9).
2. Cross midnight; press EOD at 6/10 04:00.
3. `day = new Date()` → 6/10 → file `20260610.md`, heading `# 2026-06-10`.
4. `buildTimeline` / the `dayLogs` filter scope to 6/10 → **every 6/9 entry is
   excluded** → Created / Completed / Meetings / Activity all render empty.
5. `clearDay()` wipes `logs` regardless of calendar day → **6/9's record is gone**
   from both the file and the app.

The only recovery is the session-only Undo, which a relaunch discards.

The root cause is two-fold: (a) the working day is `new Date()` instead of the
session's day, and (b) the calendar-day filter assumes `logs` may span multiple
days, when in fact EOD clears `logs` every time, so the blob always holds exactly
one session.

## 2. Approach

Persist **when the current session started** and derive everything from it.

- Add `sessionStartedAt: string | null` to the blob (persisted; an in-memory
  field would re-introduce the same loss across a relaunch).
- Working day = `localDayKey(sessionStartedAt)`. EOD targets this day, not now.
- Worked time = `now − sessionStartedAt` (for a "you worked Nh Mm" line).
- **Remove the calendar-day filter.** Invariant: `logs` in the blob = exactly one
  session (cleared every EOD). `buildTimeline` and the daily export treat the
  whole current `logs` as one session, so a session crossing midnight survives in
  both the UI and the exported file.

### When a session starts

1. **Explicit:** a `Start day` button in the empty-state greeting card (§6).
2. **Implicit:** the first day-scoped mutation while `sessionStartedAt == null`
   auto-sets it to `now()`. So a user never has to press `Start day` — it just
   makes the morning state nicer and lets us warn about overwrites.

### Empty-state greeting (only when `timeline.length === 0`)

- **Morning / fresh** (`canUndoEndOfDay === false` && `sessionStartedAt == null`):
  "Good morning" + `Start day`.
- **Just after EOD** (`canUndoEndOfDay === true`): "That's a wrap for today" +
  "You worked {h}h {m}m" + `Undo end of day` + `Start day`. `Start day` is
  **disabled while the working day hasn't rolled over**
  (`localDayKey(now) === lastSessionDay`).
- **Session started but no activity yet** (`sessionStartedAt != null`, not the
  EOD case): keep the existing "No activity yet." (no greeting).

`Start day` confirms before overwriting: if today's daily file already exists, ask
"A daily log for today already exists — start a new day and overwrite it at the
next end of day?".

### Settled details (from the prior discussion)

- After EOD + relaunch → show the "morning" state (Undo is gone post-relaunch
  anyway, so this is natural).
- Same-day `Start day` is disabled, but the first activity auto-starts regardless.
- Button label is `Start day` (the working day can be yesterday, so not "today").
- EOD stays on the Rail; Undo stays on the Rail **and** appears in the post-EOD
  card.

---

## 3. Domain layer (pure TS)

### 3.1 [fileStore.ts](../electron/main/store/fileStore.ts)

- Add `sessionStartedAt: string | null` to `PersistedBlob`.
- Add `sessionStartedAt: null` to `emptyBlob()`.
- No migration (consistent with the existing "no schema version" comment). `load`
  trusts the parsed shape; the service defends a missing field with `?? null`.

### 3.2 [timeline.ts](../client/domain/timeline.ts) — drop the day filter

- Reduce `buildTimeline(logs)` to **sort-only**: delete `BuildTimelineOptions`,
  the `day` parameter, and the `localDayKey` filter. `logs` is one session, so no
  day-scoping is needed — it only orders ascending by `createdAt` (stable).
- Update the doc comment: "`logs` is cleared every EOD, so this only orders."
- `localDayKey` is exported here but only used internally by the filter and is
  **not imported elsewhere** (service and dailyLog each define their own copy).
  Remove the export (drop it, or down-scope to a private helper if a future caller
  needs it). Confirm no external importers before deleting.

### 3.3 [dailyLog.ts](../electron/main/export/dailyLog.ts) — drop the day filter

- Delete the `dayLogs` filter; pass `logs` straight into `itemRows` (Created /
  Completed cover the whole session).
- Change `buildTimeline(logs, { day })` → `buildTimeline(logs)`.
- **Keep** the `day` parameter — it is still needed for the `# YYYY-MM-DD`
  heading and the filename (the caller passes the working day). It no longer
  drives any filtering.

These two pure functions are where the "calendar-day independence" is actually
provable in tests (we can't stub `new Date()` for the live EOD path — see §7).

---

## 4. service / store layer

### 4.1 [service.ts](../electron/main/store/service.ts) `TodoService`

Fields:

- `private sessionStartedAt: string | null` — read from `blob.sessionStartedAt ??
  null` in the constructor; included in `persist()`.
- `private lastSessionDay: string | null = null` — **in-memory only**; the
  `YYYY-MM-DD` finalized by the most recent EOD, used for the same-day `Start day`
  disable. Lost on relaunch (intentional — see §9).

Add `sessionStartedAt` to the `persist()` blob literal.

`private ensureSession(at: string): void` — if `sessionStartedAt == null`, set it
to `at`. It does **not** call `persist()` itself; it piggybacks on the caller's
existing `persist()`. Call it at the top of every day-scoped mutator:

- `create`, `update`, `remove` (after the empty early-return), `appendLog`,
  `addMeetings`, `updateMeeting`, `saveDailyNotes`.
- **Recommendation (beyond the source plan): also call it in `restore`.** Restore
  pushes an `item.restored` system entry into `logs[]`, which is day-scoped and
  will be exported/cleared at EOD; without `ensureSession` that entry could land
  with no session day. Calling it keeps the invariant "anything in `logs[]`
  belongs to a started session."
- **Not** `reorder` (no day-scoped content), and **not** `editLog` / `removeLog`
  (they mutate an existing entry, which can only exist if a session already
  started).

`async startDay(): Promise<string | null>` — if `sessionStartedAt == null`, set it
to `now()` and `persist()`. Already in a session → no-op. Returns the current
value.

`endOfDay()` rewrite (the core change):

1. `captureUndoSnapshot()` (unchanged).
2. ```ts
   const startedAt = this.sessionStartedAt;
   const day = startedAt ? new Date(startedAt) : new Date();
   this.lastSessionDay = localDayKey(day);
   const workedMinutes = startedAt
     ? Math.round((Date.now() - new Date(startedAt).getTime()) / 60000)
     : null;
   ```
3. No-vault path: `clearDay(); return null;` (unchanged shape — but `clearDay`
   now also clears `sessionStartedAt`, §below).
4. Replace **every** `new Date()` in the body — `todayKey`, `vault.dailyPath(...)`,
   the `exportDailyLog(..., day)` argument — with the `day` computed above. (The
   `at` used to stamp `archivedAt` stays `now()` — that is the real archive
   moment, not the working day.)
5. Change the "changed today" mirror test to be **session-based**:
   ```ts
   const changedThisSession =
     (startedAt != null && it.updatedAt >= startedAt) || touchedToday.has(it.id);
   ```
   ISO strings sort lexicographically = chronologically. This is strictly more
   correct than the current calendar-day test: title/notes edits don't emit a
   curated system entry (so they're absent from `touchedToday`), but
   `updatedAt >= startedAt` still catches them.
6. `clearDay()` last (now also clears `sessionStartedAt`).
7. Add `workedMinutes` to the returned `ExportSummary`.

`clearDay()` update:

- Early-return guard gains `&& this.sessionStartedAt === null` so a `Start
  day`-only, zero-activity EOD still tears the session down.
- On clear, also set `this.sessionStartedAt = null`. (Keep the trailing
  `persist()`.)

`async getSessionState(): Promise<SessionState>`:
```ts
return {
  startedAt: this.sessionStartedAt,
  canUndoEndOfDay: this.undoSnapshot !== null,
  lastSessionDay: this.lastSessionDay,
};
```
(The existing `canUndoEndOfDay()` predicate can stay or be folded in here.)

`async dailyLogExists(): Promise<boolean>`: `false` with no vault; otherwise
`fs.access` (or equivalent) on `vault.dailyPath(new Date())` — the **current
calendar day's** file, since `Start day` is what calls this and it uses `now()`.

> Undo interaction (known limitation, documented): undoing right after EOD merges
> the day's streams back as today. The rare "start a new session across midnight
> without relaunching, then undo the previous session" case could merge the prior
> day's log — out of scope here (see §9).

### 4.2 [memoryStore.ts](../client/store/memoryStore.ts) (test / fallback parity)

- Add `sessionStartedAt` / `lastSessionDay` fields + `ensureSession`, called from
  the same mutators (`create` / `update` / `remove` / `appendLog` / `addMeetings`
  / `updateMeeting` / `saveDailyNotes`; restore is a no-op throw here, so skip).
- Implement `startDay` / `getSessionState` / `dailyLogExists` (always `false`).
- In `endOfDay`: record `lastSessionDay`, clear `sessionStartedAt`. `workedMinutes`
  may be `null` (the memory summary is `null` overall anyway).

### 4.3 [types.ts](../client/store/types.ts)

Add `SessionState`:
```ts
export interface SessionState {
  startedAt: string | null;       // ISO; null = no session yet
  canUndoEndOfDay: boolean;       // an EOD this session can still be undone
  lastSessionDay: string | null;  // YYYY-MM-DD finalized by the last EOD (session-only)
}
```
Add `workedMinutes: number | null;` to `ExportSummary`. Add to the `TodoClient`
interface (these are main-initiated/renderer-driven, like the meeting/notes
reads):
```ts
startDay(): Promise<string | null>;
getSessionState(): Promise<SessionState>;
dailyLogExists(): Promise<boolean>;
```

---

## 5. IPC / preload / bridge / ipcStore

Three new channels, all renderer-driven (**no `store-changed` broadcast**):

- `todaily:start-day` → `service.startDay()`
- `todaily:session-state` → `service.getSessionState()`
- `todaily:daily-exists` → `service.dailyLogExists()`

Files:

- [ipc.ts](../electron/main/ipc.ts): three thin `ipcMain.handle` pass-throughs.
- [preload/index.ts](../electron/preload/index.ts): three methods on the bridge
  object.
- [ipcBridge.ts](../client/store/ipcBridge.ts): add the three to `TodaiilyBridge`
  and import `SessionState`.
- [ipcStore.ts](../client/store/ipcStore.ts): three pass-throughs over `bridge()`.

(The `TodaiilyBridge` ↔ preload type check enforces all four files stay in sync.)

---

## 6. Renderer ([App.tsx](../client/App.tsx) + new component)

### 6.1 State

- `const [session, setSession] = useState<SessionState>({ startedAt: null, canUndoEndOfDay: false, lastSessionDay: null })`.
- `const [lastWorkedMinutes, setLastWorkedMinutes] = useState<number | null>(null)`.
- Fold `store.getSessionState()` into the `Promise.all` of both the initial-load
  effect (~[App.tsx:186](../client/App.tsx#L186)) and `refresh` (~[App.tsx:122](../client/App.tsx#L122)),
  calling `setSession`.
- **Replace the standalone `canUndoEndOfDay` state** (currently
  [App.tsx:84](../client/App.tsx#L84), set true on EOD / false on undo) with
  `session.canUndoEndOfDay`. This is an upgrade: it survives a re-sync and is
  correctly `false` after a relaunch (the snapshot is in-memory in main). Pass
  `session.canUndoEndOfDay` to the `Rail` (currently `canUndoEndOfDay` prop at
  [App.tsx:1122](../client/App.tsx#L1122)).
- `endOfDay` success (~[App.tsx:466](../client/App.tsx#L466)): set
  `lastWorkedMinutes` from `summary?.workedMinutes ?? null`, then `refresh()`
  (which now refreshes `session`). Drop the `setCanUndoEndOfDay(true)` line.
- `undoEndOfDay` success (~[App.tsx:493](../client/App.tsx#L493)): clear
  `lastWorkedMinutes`; `refresh()` re-pulls session. Drop `setCanUndoEndOfDay`.

### 6.2 Handlers

```ts
const startDay = useCallback(async () => {
  if (await store.dailyLogExists()) {
    if (!window.confirm(
      "A daily log for today already exists.\n\nStarting a new day will overwrite it at the next end of day. Continue?",
    )) return;
  }
  await store.startDay();
  setLastWorkedMinutes(null);
  await refresh(); // re-pulls session (and the rest)
}, [refresh]);
```

### 6.3 New component `DayGreeting` ([client/components/DayGreeting.tsx](../client/components/DayGreeting.tsx))

Props: `{ session: SessionState; workedMinutes: number | null; onStartDay: () => void; onUndo: () => void }`.
Uses `new Date()` for the same-day check.

- `session.canUndoEndOfDay` (just after EOD):
  - "That's a wrap for today." + "You worked {h}h {m}m." (formatted from
    `workedMinutes`; omit the line if `null`).
  - `Undo end of day` → `onUndo`.
  - `Start day` → `onStartDay`, **disabled** when
    `localDayKey(new Date()) === session.lastSessionDay`.
- else if `session.startedAt == null` (morning):
  - "Good morning." + `Start day`.

Draft copy (English, not final): morning "Good morning" / sub "Ready when you
are."; evening "That's a wrap for today" / "You worked {h}h {m}m"; buttons "Start
day" / "Undo end of day".

### 6.4 [ActivityLog.tsx](../client/components/ActivityLog.tsx)

- Add `emptyState?: ReactNode`. When `timeline.length === 0`, render
  `emptyState ?? <existing "No activity yet.">` in place of the current empty
  block ([ActivityLog.tsx:83-86](../client/components/ActivityLog.tsx#L83)).
- In [App.tsx](../client/App.tsx), pass `emptyState={<DayGreeting … />}` to the
  Todo-mode `ActivityLog` ([App.tsx:1262](../client/App.tsx#L1262)) **and** to
  `DailyNotesPage` ([App.tsx:1249](../client/App.tsx#L1249)) **only when**
  `session.startedAt == null || session.canUndoEndOfDay`. When a session is
  started and it's not the post-EOD case, pass no `emptyState` (keep "No activity
  yet.").
- [DailyNotesPage.tsx](../client/components/DailyNotesPage.tsx) embeds
  `ActivityLog` ([DailyNotesPage.tsx:93](../client/components/DailyNotesPage.tsx#L93)):
  add a pass-through `emptyState?: ReactNode` prop and forward it.
- Do **not** pass `emptyState` to any other timeline surface (Meeting / Wiki
  comment panes don't exist here, but keep the greeting scoped to the day stream).

---

## 7. Tests

- **timeline.test.ts**: delete / rewrite the `{ day }` and "day filter excludes
  yesterday's entries" cases. New expectation: returns all entries sorted,
  regardless of day. Delete the "defaults to now" case (no longer meaningful).
- **dailyLog.test.ts**: add the regression that *is* the bug — pass 6/9 `logs` with
  `day` = 6/10 and assert Created / Completed / Activity still contain the 6/9
  entries (nothing dropped by calendar day), and that the heading is derived from
  `day`.
- **service.endOfDay.test.ts** / **service.test.ts**:
  - After EOD, `sessionStartedAt` is `null` (via `getSessionState`).
  - `Start day` only (zero activity) → EOD still clears the session (the
    `clearDay` early-return fix).
  - The first mutation auto-sets `sessionStartedAt`.
  - `ExportSummary.workedMinutes` is derived from `startedAt`.
  - The mirror test fires on the session basis (`updatedAt >= startedAt` /
    `touchedToday`), including a title-only edit (no curated entry) being mirrored.
  > The live "crossing midnight" can't be tested directly (we can't stub
  > `new Date()` in `endOfDay`); calendar-day independence is proven via the pure
  > `exportDailyLog` / `buildTimeline` tests above.
- **memoryStore.test.ts**: minimal `startDay` / `getSessionState` parity.

---

## 8. Implementation order

This is one cohesive feature (a single persisted field threaded through every
layer), not a set of independently shippable phases — land it in one or a few
commits. The order below is just bottom-up so each layer keeps typechecking as you
go.

1. **Domain purity:** drop the day filter in `buildTimeline` / `exportDailyLog`;
   update their tests.
2. **Persistence:** `PersistedBlob.sessionStartedAt` + `emptyBlob`.
3. **service:** fields + `ensureSession` + `startDay` + `getSessionState` +
   `dailyLogExists`; rewrite `endOfDay` / `clearDay`; tests.
4. **memoryStore** parity.
5. **types + IPC + preload + ipcBridge + ipcStore:** wire the three channels.
6. **renderer:** `DayGreeting`, `ActivityLog.emptyState` (+ `DailyNotesPage`
   pass-through), App state/handler wiring, retire the local `canUndoEndOfDay`.
7. `npm run typecheck` / `npm test` / `npx biome check --write`, then manual check
   (Start day → activity → EOD as if past midnight → the right working-day file
   holds everything).

---

## 9. Considerations / known limitations

- The working day can be **yesterday**, so the UI label is `Start day`, not
  "today".
- A relaunch drops `lastSessionDay` and the undo snapshot → the morning state
  shows (by design).
- **Undo during a new session that crossed an EOD** can merge the prior log — out
  of scope, needs separate thought.
- **Empty-day EOD** (no session, empty logs/meetings/notes) may stay a no-op that
  writes no daily file (avoids spawning empty files). Optionally early-return at
  the top of `endOfDay`; a nice-to-have, not required.
- Existing data is recreated, not migrated (a missing `sessionStartedAt` reads as
  `null`).
