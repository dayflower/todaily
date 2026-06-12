# PLAN-KEYBOARD (implementation plan for full keyboard operability)

> Status: **implementation plan**. Key assignments are final (see PLAN-KEYBOARD.ja.md §9).
> This document turns the design in [PLAN-KEYBOARD.ja.md](PLAN-KEYBOARD.ja.md) into a
> phased, code-grounded build plan. Read the design doc first for rationale; this
> file is the "what to touch, in what order".

## 0. Recap of the goal

Today only **Layer 1** exists — modifier-based global commands declared in
[client/lib/shortcuts.ts](../client/lib/shortcuts.ts), bound by
[client/lib/useKeybindings.ts](../client/lib/useKeybindings.ts), and dispatched
by the `runShortcut` switch in [client/App.tsx](../client/App.tsx). Because every
combo carries ⌘/Ctrl, the hook fires anywhere without guarding focus.

We are adding **Layer 2** — a Gmail/Linear-style **cursor + single-key commands**:
a roving cursor inside the active pane, plus unmodified single-key actions that
fire only when focus is **not** in a text field. The cursor and dispatch live in
`App.tsx` (which already owns all mutation logic); panes stay presentational,
receiving a `cursorId` and emitting "move cursor here" upward.

Layer boundary:
- **Layer 1** (with modifier) = global, fires regardless of focus (unchanged).
- **Layer 2** (no modifier, single key) = acts on the cursor item, **gated by
  `isEditableTarget`** (INPUT / TEXTAREA / SELECT / contentEditable). The existing
  `isEditableTarget` in `useKeybindings.ts` is reused as that gate.

## 1. Architecture decisions (from design §7/§8, restated for implementation)

1. **App owns `{ region, cursorId }` only.** `region ∈ {board, timeline, meetings}`;
   `cursorId` is the id of the cursored entity (item / log entry / meeting). Store
   the **id, not an index** — so when the underlying list changes (toggle done,
   filter change, deletion) we can re-resolve "cursor item vanished → fall back to
   a neighbor" correctly.
2. **Movement math is a pure selector in `client/domain/`.** List navigation order
   is **visual (DOM) order**, including expanded child rows — this is *not* the
   `boardNodes` parent/child shape, so a dedicated flattening selector is needed.
   Kanban is a 2-D grid (columns = `STATUS_ORDER`, each column a vertical card list).
3. **Dispatch is symmetric with Layer 1.** A single App handler resolves
   "cursor entity → existing handler" (`toggleDone`, `changeStatus`, etc.). No new
   mutation paths; App stays the only mutation owner.
4. **Panes are pure.** They take `cursorId` + an `onCursorTo(id)` callback, draw the
   focus ring, and report click/hover as "move cursor here". No pane owns cursor state.
5. **Single source of truth for help.** Layer-2 bindings are registered in the
   `SHORTCUTS` registry (like `manual: true` today) so `ShortcutHelp` and the hint
   bar never drift from the real bindings.

## 2. Final key bindings (reference — see design §3/§8)

Board cursor:

| Key | Action | Existing handler |
|---|---|---|
| `↓` / `↑` | move cursor next/prev row | (new: roving) |
| `→` / `←` | List: expand/collapse subtree · Kanban: move column | `onToggleExpand` / §Phase C |
| `Shift+Enter` / `o` | open detail page | `onOpen` |
| `x` | toggle done | `onToggleDone` |
| `s` | open status menu (↑↓ select) | `onChangeStatus` |
| `v` | open horizon menu | `onChangeHorizon` |
| `*` | toggle star | `onToggleStar` |
| `Enter` / `e` | rename in place (inline edit) | `startEdit` |
| `#` / `Delete` | delete (confirmed) | `onDelete` |

Timeline cursor:

| Key | Action | Existing handler |
|---|---|---|
| `↓` / `↑` | move cursor next/prev entry | (new: roving) |
| `e` | edit in place (**user entries only**) | ActivityLog edit |
| `#` / `Delete` | delete (**user entries only**, confirmed) | ActivityLog remove |

Kanban (2-D, design §8):

| Key | Action |
|---|---|
| `↑` / `↓` | move cursor within current column |
| `←` / `→` | move cursor to adjacent column (remember vertical index, clamp) |
| `Shift+←` / `Shift+→` | **move** the card to prev/next status column |
| `Shift+↑` / `Shift+↓` | reorder the card within its column |

Notes: symbol keys stay shift-required (`*` star, `#` delete). `Space` is **not**
used for done — `x` only. `?` (unmodified, outside inputs) opens help.

## 3. Phased build

The phases follow design §6; each is independently shippable.

---

### Phase A — Board roving cursor + core single-key commands

**Outcome:** arrow-key cursor over the List board with a visible focus ring, plus
`x` / `Shift+Enter` / `o` / `*` / `Enter` / `e` / `#`. Biggest perceived jump.

**Domain (new, pure + tested):**
- New `client/domain/navigation.ts` (name TBD):
  - `flattenListOrder(nodes: BoardNode[], expanded: Set<string>): string[]` — the
    visual DOM order of row ids: each top-level node, then (if expanded) its child
    rows, matching exactly how [ListView](../client/components/ListView.tsx) renders
    (top row → optional description block has no cursor → child rows). Detached
    cross-horizon child rows are included as their own entries.
  - `nextCursor(order: string[], current: string | null, dir: 1 | -1): string | null`
    — clamp at the ends; if `current` is absent, start at the first/last.
  - `resolveCursor(order: string[], current: string | null): string | null` — if
    `current` still exists return it, else fall back to the same position's neighbor
    (used after deletes / filter changes).
- Tests in `navigation.test.ts` (flatten order with/without expansion, neighbor
  fallback on removal, clamp at ends).

**State (App.tsx):**
- Add `region` (default `"board"`) and `cursorId` (`string | null`) state, plus
  refs mirroring them for the keydown handler (same pattern as `viewRef` /
  `horizonRef`).
- Derive `boardOrder = flattenListOrder(boardNodes, expanded)` via `useMemo`.
- A `useEffect` re-resolves `cursorId` whenever `boardOrder` changes
  (`setCursorId(resolveCursor(boardOrder, cursorId))`), so the cursor never points
  at a vanished row.
- On `quickAdd` / item create, set `cursorId` to the new id (design §5.6: create →
  inline edit → cursor follows → continue with `x`/`s`).

**Layer-2 key handling:**
- Extend [useKeybindings](../client/lib/useKeybindings.ts) with a second callback,
  e.g. `onLayer2(e, key, mods)` — or better, give the hook an `onItemKey` that is
  invoked **only when `!isEditableTarget(e.target)`** and the event has no
  ⌘/Ctrl/Alt. Keep Layer-1 matching first; Layer-2 second. Reuse the existing
  `isEditableTarget`.
  - Decision: keep one window listener. After the Layer-1 `SHORTCUTS` loop fails to
    match, if focus is not editable, hand the event to a Layer-2 dispatcher passed
    from App.
- App's Layer-2 dispatcher (mirrors `runShortcut`): a switch on the normalized key
  that resolves `cursorId` → existing handler:
  - `ArrowDown`/`ArrowUp` → `setCursorId(nextCursor(...))` (+ scroll-into-view).
  - `ArrowRight`/`ArrowLeft` → `toggleExpand(cursorId)` (List; Kanban deferred to C).
  - `x` → `toggleDone(cursorId)`; `*` → `toggleStar(cursorId)`;
    `o`/`Shift+Enter` → `openDetail(cursorId)`;
    `#`/`Delete` → confirm + `deleteItem(cursorId)`.
  - `Enter`/`e` → start inline rename (see below).

**Inline rename trigger:**
- Today inline edit is owned inside [ItemRow](../client/components/ItemRow.tsx)
  (`editing` local state, started by clicking the title) and seeded for new items
  via `initialEditing`/`editingItemId` props from
  [ListView](../client/components/ListView.tsx) → App's `editingNewItemId`.
- To trigger rename from a keypress, generalize this: lift "which item is editing"
  to a single App-owned `editingItemId` (rename of the existing `editingNewItemId`),
  and have `ItemRow` enter edit mode when `item.id === editingItemId`. `Enter`/`e`
  on the cursor sets `editingItemId = cursorId`. On commit/cancel, `ItemRow` calls
  `onInitialEditDone` → App clears it. This keeps create-then-edit and key-then-edit
  on one path.

**UI / focus ring (design §5.1):**
- Pass `cursorId` + `onCursorTo` into `ListView` → `ItemRow`. `ItemRow` renders a
  cursor style (`ring-1 ring-primary-300 bg-primary-50/40`) distinct from
  `hover:bg-slate-50`. Click/hover on a row calls `onCursorTo(item.id)`.
- `scrollIntoView({ block: "nearest" })` on the cursored row after a move (ref on
  the cursored `ItemRow`, or query by a `data-cursor` attribute).

**Done when:** arrow keys move a visible cursor in List, and the seven core keys act
on it; typing in the inline editor / composer is unaffected (gated).

---

### Phase B — `s` / `v` open menus; menus become keyboard-driven

**Outcome:** `s` opens the status menu, `v` the horizon menu, both navigable with
↑↓, Enter to confirm, Esc to cancel — "everything from the keyboard" is complete
for the board.

**Menu components:**
- [StatusPill](../client/components/StatusPill.tsx) and the horizon menu both wrap
  [MenuPill](../client/components/MenuPill.tsx) (open/close via
  [useAnchoredMenu](../client/components/useAnchoredMenu.tsx)); the kebab horizon
  submenu lives in [KebabMenu](../client/components/KebabMenu.tsx).
- Make `MenuPill` a small **roving menu**: when open, ↑↓ move a highlighted option,
  Enter selects, Esc closes, focus is trapped in the menu (see Phase D trap helper).
  Add an imperative open API (e.g. `open()` via ref, or a controlled `open` prop)
  so App can open it for the cursor item without a click.

**Wiring `s` / `v`:**
- Option 1 (preferred): App holds an `openMenu` state `{ itemId, kind: "status" | "horizon" } | null`.
  `s`/`v` set it for `cursorId`; the cursored `ItemRow`'s `StatusPill` /
  horizon control reads "should I be open?" from a prop and opens itself, focusing
  the menu. Selection routes to `onChangeStatus`/`onChangeHorizon` as today.
- Horizon currently lives only inside `KebabMenu`'s submenu; to give `v` a direct
  target, add a horizon `MenuPill` (or expose the submenu as openable). Decide:
  either surface a standalone horizon pill on the row, or open the kebab submenu
  programmatically. Recommend a dedicated horizon `MenuPill` driven the same way as
  status (cleaner keyboard model; visually it can stay compact / dot-only).

**Done when:** `s`/`v` open the respective menu on the cursor item, fully operable
with ↑↓/Enter/Esc, and pointer behavior is unchanged.

---

### Phase C — Pane switching + Timeline/Meetings cursors + Kanban grid nav & card moves

**Outcome:** `Tab`/`Shift+Tab` cycle visible panes; cursor + keys work in Timeline
and Meetings; Kanban gets 2-D nav and `Shift`+arrow card moves.

**Pane switching (design §5.5):**
- `Tab`/`Shift+Tab` (single key, outside inputs only) cycle `region` across the
  **currently visible** panes (Board → Timeline → Meetings), honoring
  board-collapsed / meetings-hidden state. Inside an editor, let Tab behave normally.
- Moving region sets `cursorId` to that pane's first/last entity (or restores a
  per-region remembered cursor — keep one cursor id per region in App state, e.g.
  `cursorByRegion: Record<Region, string | null>`).

**Timeline cursor (design §3 Timeline table):**
- `store.timeline()` is already folded into App as `LogEntry[]` (user + system).
  Add a Timeline navigation order (just the timeline array's order) and a `cursorId`
  for region `timeline`.
- Pass `cursorId` + `onCursorTo` into [ActivityLog](../client/components/ActivityLog.tsx);
  draw the ring on the cursored entry. System entries **can** hold the cursor
  (read-only / link follow) but `e` no-ops on them.
- `e` → start inline edit on a **user** entry (ActivityLog already owns per-entry
  `editing` state; lift the trigger the same way as ItemRow rename, or expose an
  imperative "edit this id"). `#`/`Delete` → confirm + remove (user only). Keep the
  `kind:"system"` guard (`editLog`/`removeLog` already reject system).
- No `Enter` binding in Timeline (no rename concept; `e` only).

**Meetings cursor:**
- Mirror the Timeline treatment for [MeetingsPane](../client/components/MeetingsPane.tsx):
  arrow nav over the meeting list, `Enter`/`o` open the meeting page, `x` toggle
  done, `#`/`Delete` delete. (Confirm exact key set against design before building;
  Meetings keys aren't enumerated in §3 — keep them consistent with Board.)

**Kanban 2-D (design §8):**
- New selector(s) in `navigation.ts`: build the grid from
  `kanbanColumns(items)` (already in [selectors.ts](../client/domain/selectors.ts)),
  and a `kanbanMove(grid, current, dir, withVerticalMemory)` that:
  - ↑/↓ within column; ←/→ across columns clamping a remembered vertical index;
    empty columns place the cursor on the header/placeholder (where `n` adds a new
    item).
- `Shift+←`/`Shift+→` → `changeStatus(cursorId, nextStatus)` (cursor follows the
  card). `Shift+↑`/`Shift+↓` → in-column reorder (reuse the existing dnd reorder
  path / a `moveWithinStatus` selector). These must not collide with List's `→`/`←`
  expand — they're dispatched per active `view`.
- Pass `cursorId` + `onCursorTo` into [KanbanView](../client/components/KanbanView.tsx)
  and its card rows; draw the ring.

**Done when:** all three panes are cursor-navigable, Tab cycles them, and Kanban is
fully drag-free via the keyboard.

---

### Phase D — Hint bar, focus traps, `?` single-key, help split by layer

**Outcome:** discoverability + polish.

- **Context hint bar (design §5.2):** a one-line footer that shows the pressable
  keys for the focused region (e.g. `x done · e open · s status · ? help`), built
  from the `SHORTCUTS` registry filtered to the active region. Toggleable via a
  setting (persist in `settings.json` if it should survive restarts, else local UI
  state). Keep it a lightweight always-on companion to `⌘?`.
- **Single-key `?` help (design §5.3):** when focus is not in an input, bare `?`
  opens `ShortcutHelp` (today only `⌘?`). Add via the Layer-2 dispatcher or a second
  `?` combo entry; reuse `ignoreShift` semantics.
- **Focus traps (design §5.4):** trap Tab within `ShortcutHelp`, `SettingsScreen`,
  and each popover; Esc closes (already wired through `handleBack`); restore focus
  to the opener on close. Add a small reusable `useFocusTrap(ref)` hook.
- **Help split by layer (design §5.7):** register Layer-2 bindings in `SHORTCUTS`
  (with `manual: true`-style "display only" markers, plus a region/section tag), and
  split [ShortcutHelp](../client/components/ShortcutHelp.tsx) into
  "Global (⌘)" and "Item / cursor (single key)" sections. Extend `ShortcutDef` with
  the needed metadata (e.g. `layer: 1 | 2`, optional `region`).

## 4. Cross-cutting concerns

- **Gate correctness:** every Layer-2 key must early-return inside editable targets;
  verify against the Lexical editors (composer, detail notes, wiki, meeting notes —
  all `contentEditable`), inline rename inputs, and `SELECT`s. The existing
  `isEditableTarget` covers these.
- **`preventDefault` discipline:** arrows must not scroll the pane when consumed;
  `Tab` must not move DOM focus when used for region cycling; bare `?`/letters must
  not type anywhere. Only `preventDefault` on a matched Layer-2 key.
- **Registry stays the single source of truth** for both help and the hint bar — no
  hard-coded key lists in components.
- **No new mutation owners:** App's Layer-2 dispatcher only calls existing handlers.
- **Tests:** keep the movement/selector logic pure and unit-tested in `domain/`;
  `matchesCombo`-style pure matchers stay testable. Component wiring is verified
  manually (Electron) per the repo's testing posture.

## 5. File touch map

- `client/domain/navigation.ts` (+ `.test.ts`) — **new**: list-flatten order,
  cursor next/resolve, Kanban grid nav/move selectors.
- `client/lib/useKeybindings.ts` — add the gated Layer-2 dispatch path.
- `client/lib/shortcuts.ts` / `client/components/ShortcutHelp.tsx` — register Layer-2
  bindings; add `layer`/`region` metadata; split help sections (Phase D).
- `client/App.tsx` — `region` + `cursorId` (per-region) state + refs; board/timeline
  order memos; cursor re-resolve effect; Layer-2 dispatcher; `s`/`v` open-menu state;
  generalize `editingItemId`.
- `client/components/ListView.tsx`, `ItemRow.tsx` — `cursorId`/`onCursorTo`, focus
  ring, scroll-into-view, keyboard-openable status/horizon menu.
- `client/components/KanbanView.tsx` (+ card row) — cursor ring, grid nav, card move.
- `client/components/ActivityLog.tsx` — cursor ring, keyboard edit/remove (user only).
- `client/components/MeetingsPane.tsx` — cursor ring, keyboard actions.
- `client/components/MenuPill.tsx`, `StatusPill.tsx`, `KebabMenu.tsx` — roving menu,
  imperative/controlled open (Phase B).
- New `useFocusTrap` hook + hint-bar component (Phase D).

## 6. Definition of done per phase

- **A:** List board cursor + 7 core keys; gated; create-then-edit-then-act flow.
- **B:** `s`/`v` open keyboard-driven status/horizon menus.
- **C:** Tab pane cycling; Timeline + Meetings cursors; Kanban grid nav + card moves.
- **D:** hint bar, focus traps, bare `?`, layer-split help.

Run `npm run typecheck`, `npm test`, and `npx biome check` before considering each
phase done (repo convention).
