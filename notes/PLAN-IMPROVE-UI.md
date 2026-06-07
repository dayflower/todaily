# PLAN-IMPROVE-UI.md

Implementation plan for the **shell re-layout**: turn Todaily from a stacked
"toolbar / board / activity-log" column into a **Slack-style two-column shell**
where the activity log is the always-present base and the TODO board is a
collapsible overlay that floats down over it.

This is a renderer-only change (no domain, store, IPC, or persistence changes).
Read [SPEC.md](SPEC.md) §5.10 and the current [client/App.tsx](../client/App.tsx)
first — App.tsx owns all the layout and mutation wiring this plan reshapes.

## Motivation

The board today is a permanent top region (`flex-1`) sitting above the activity
log, with a permanent [Toolbar](../client/components/Toolbar.tsx) on top that
stays visible even when the board is collapsed. The new mental model:

- The **activity log is the primary surface** — always visible, full height.
- The **TODO board is an overlay** that slides down from the top and *floats
  over* the log (z-index, not layout flow). Collapsing it reveals the log fully
  underneath; the log's scroll position is never disturbed by board open/close.
- **Board-specific controls live inside the overlay**, not on a global toolbar.
  Collapsed, the overlay shows only a one-line summary.
- A thin **icon rail** on the left (app mark on top, End of day on the bottom)
  replaces the old toolbar's leftover responsibilities.

## Target layout

```
┌──────┬───────────────────────────────────┐
│ [▣]  │  ▼ Today (2/5)   [List][Kanban][⭐][Arch] │  ← overlay header (floats)
│      │   · task A                          │
│ rail │   · task B                          │     List: height = min(content, 70vh)
│ ~56px│ ┄┄┄┄(log shows through below)┄┄┄┄  │     overflow → scroll inside overlay
│      │   log msg …                         │
│      │   log msg …                         │  ← base: ActivityLog (always full height)
│      │   log msg …                         │
│ [☾]  │   [ composer ]                      │  ← composer always exposed
└──────┴───────────────────────────────────┘
   left rail        main column (log + composer; overlay floats within this column only)
```

### Behaviors

- **Icon rail** (left, ~56px, always present — including loading and detail
  routes):
  - Top: app mark (`ListChecks`, placeholder), `title="Todaily"`, click → `#/`
    (home / back to board).
  - Bottom: End of day (`Sunset`, placeholder), `title="End of day"`, calls the
    existing `endOfDay()`.
  - Icons are placeholders, free to change later. No text labels — icon +
    tooltip only.
- **Main column**: `ActivityLog` (log scroll area + pinned composer) fills it,
  always full height. The TODO overlay is `absolute`-positioned to the top of
  this column with `z-index`, so it covers the top of the log without pushing it.
- **Overlay — collapsed**: a thin handle showing `▼ {Horizon} ({done}/{all})`,
  scoped to the **currently selected horizon** (e.g. `Today (2/5)` = 2 of 5 Today
  items done). When the Archived lens is selected, show `Archived (N)` (no done
  count). Controls are hidden when collapsed.
- **Overlay — expanded, List view**: height = `min(content, 70vh)`; content
  beyond 70vh scrolls inside the overlay. The overlay header carries the Horizon
  selector, List/Kanban toggle, Star filter, and Archived toggle.
- **Overlay — expanded, Kanban / Horizon / Archived**: **maximized** — fills the
  main column at full height (covers the log entirely; these are full-screen
  lenses). Collapsing returns instantly to the handle and the log.
- **Detail route** (`#/item/:id`): the rail stays; only the **main column** swaps
  to the detail page (no longer a separate full-screen route).

## Component changes

### New: `client/components/Rail.tsx`
The left icon rail. Props: `onHome: () => void`, `onEndOfDay: () => void`. Two
icon buttons (`ListChecks`, `Sunset` from `lucide-react`) with tooltips. Fixed
width (~`w-14`), full height, `flex flex-col justify-between`.

### New: `client/components/BoardOverlay.tsx`
Owns the overlay shell: the collapse handle, the controls header (when
expanded), and the board body. Absorbs the control markup currently in
[Toolbar.tsx](../client/components/Toolbar.tsx) (horizon nav + horizon-board
button, list/kanban toggle, Archived toggle, Star filter) — but **not** End of
day (moves to the rail). Props mirror the current Toolbar props plus
`collapsed`, `onToggleCollapsed`, `summary`, and `maximized` (derived:
`view !== "list" || archived`). Renders the board body (List/Kanban/Horizon/
Archived) it receives as children or via the same props App passes today.

Height logic:
- collapsed → handle only.
- expanded + `!maximized` (List) → `max-h-[70vh]` wrapper, `overflow-y-auto`,
  height shrinks to content (no `flex-1`).
- expanded + `maximized` (Kanban/Horizon/Archived) → `h-full` (fills the main
  column).

### Delete: `client/components/Toolbar.tsx`
Its responsibilities split between `Rail` (End of day) and `BoardOverlay`
(everything else). Remove the import/usage from App.

### `client/App.tsx` (the bulk of the work)
1. **Shell wrapper**: replace the three top-level early-returns (loading at
   [App.tsx:628](../client/App.tsx#L628), detail at
   [App.tsx:637](../client/App.tsx#L637), board at
   [App.tsx:675](../client/App.tsx#L675)) with a single persistent shell:
   `<div class="flex h-screen"> <Rail/> <main class="relative flex-1 min-w-0">…</main> </div>`.
   The `<main>` content switches on state: `loading` → spinner; `detailId &&
   detailItem` → `<DetailPage/>`; else → the board+log composite.
   `main` is `relative` so the overlay can `absolute`-position inside it.
2. **Board+log composite**: render `<ActivityLog/>` filling `main`, then
   `<BoardOverlay/>` as an `absolute inset-x-0 top-0` layer above it. Move the
   existing board-body switch (List/Kanban/Horizon/Archived, currently
   [App.tsx:690-744](../client/App.tsx#L690-L744)) into BoardOverlay.
3. **Summary**: change `boardSummary` ([App.tsx:601-607](../client/App.tsx#L601-L607))
   from active-wide totals to **horizon-scoped** using `byHorizon(items, horizon)`
   (and an `archived`-aware branch for the `Archived (N)` label). Compute
   `{ horizonLabel, done, all }`.
4. **End of day** wiring moves from Toolbar to Rail; keep `endOfDay()` as-is.
5. Keep all mutators, the hash router, `focusCapture`, optimistic writes, and
   the `pendingCapture` composer-focus effect unchanged.

## Phased plan

Each phase ends green: `npm run typecheck`, `npm test`, `npx biome check`, and a
manual `npm run dev` smoke check.

- **Phase 1 — Rail + shell skeleton.** Add `Rail.tsx`. Wrap loading/detail/board
  in the persistent two-column shell; rail always visible; detail renders in the
  main column (rail stays). End of day moves to the rail; drop it from Toolbar.
  Board still renders as today (stacked) inside `main` for now. *Verify: rail
  shows on all three states; detail keeps the rail; End of day works.*
- **Phase 2 — Extract BoardOverlay (still in flow).** Create `BoardOverlay.tsx`,
  move the Toolbar controls (minus End of day) into its header and the board-body
  switch into its body. Delete `Toolbar.tsx`. Keep it in normal flow (not floating
  yet) to isolate the extraction from the positioning change. *Verify: all
  controls work; collapse/expand works; views switch.*
- **Phase 3 — Float + height behavior.** Make the overlay `absolute` over the log.
  Apply the height rules: List → `min(content, 70vh)` + internal scroll; Kanban/
  Horizon/Archived → maximized (full main-column height). Ensure the composer is
  never covered (overlay descends from the top; the log's scroll area sits behind
  it). *Verify: log shows through below the List overlay; log scroll position
  unchanged across open/close; maximized lenses cover the log; collapse restores.*
- **Phase 4 — Horizon-scoped summary + polish.** Switch `boardSummary` to the
  selected-horizon `{label} ({done}/{all})` form, with `Archived (N)` when the
  Archived lens is active. Add a slide transition for the overlay; finalize
  placeholder icons/tooltips. Update [SPEC.md](SPEC.md) §5.10 to describe the new
  shell. *Verify: summary tracks the selected horizon; Archived label correct.*

## Edge cases & risks

- **Composer focus / global hotkey.** `focusCapture`
  ([App.tsx:119-124](../client/App.tsx#L119-L124)) sets `boardCollapsed=false`;
  the composer lives in `ActivityLog` (base layer), so it stays focusable whether
  the overlay is open or not. Confirm the overlay never overlaps the composer at
  the bottom (it grows downward from the top, capped at 70vh / leaves the composer
  exposed even when maximized — maximized should stop above the composer, not over
  it). **Decide:** maximized = full main height *minus the composer row*, so
  composer is always reachable.
- **Overlay covering the log when maximized.** Acceptable by design (full-screen
  lens); collapsing restores. But keep the collapse handle visible at the top of
  the maximized overlay so there's always an exit.
- **Detail in the main column.** `DetailPage` was written for a full-screen route;
  inside a narrower main column it should still work (it's already a scrollable
  page), but check its top padding/back button against the rail. The hash router
  and `backToBoard` stay unchanged.
- **z-index/scroll interplay.** The log scroll area must remain scrollable in the
  region not covered by the List overlay; pointer events on the floating overlay
  must not block the log below it (they shouldn't — the overlay only occupies its
  own box).
- **Archived/Horizon "maximize on switch".** `maximized` is derived from
  `view`/`archived`, so switching views auto-maximizes/auto-shrinks with no extra
  state. Selecting List from a maximized lens shrinks back to `min(content,70vh)`.
- **Empty states.** Preserve the existing "No tasks yet." (empty store) and "No
  activity yet." (empty timeline) messages in their new homes.

## Out of scope

- Domain / store / IPC / persistence (unchanged).
- The `local` (localStorage) and `memory` stores' behavior (unchanged).
- Final icon set (placeholders now).
- Any change to the send pipeline, end-of-day logic, or timeline merge.
