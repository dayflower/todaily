// Layer-2 keyboard decision logic, extracted as a pure function
// so the most branch-heavy part of the dispatcher — region routing, arrow
// cross/clamp, the Kanban 2-D grid, single-key → command mapping, and the
// edit/delete gating (read-only / system lines) — is testable in the plain node
// vitest env, with no DOM or React. `useKeyboardNavigation` builds a `KeySnapshot`
// from its live refs, calls `decideItemKeyAction`, then runs the returned `KeyAction`
// through the real handlers + the unavoidable DOM side effects (confirm dialogs,
// focus/blur). DOM-dependent decisions (Tab cycling, caret-in-list, pane geometry)
// deliberately stay in the hook — they can't be faithfully reproduced in node.

import {
  findKanbanPos,
  flattenCommentOrder,
  flattenTimelineOrder,
  kanbanMove,
  nextCursor,
} from "./navigation";
import {
  type EntryLog,
  type LogEntry,
  type MainMode,
  STATUS_ORDER,
  type Status,
  type View,
} from "./types";

// The keyboard-cursor pane. Single-key commands act on
// the active region's cursor; `Tab` / `Shift+Tab` cycle the visible ones.
// `composer` has no synthetic cursor — it means "focus is in the activity-log
// composer"; it joins the Tab cycle and couples with the timeline via ↑/↓.
// `main` is the overlay-route Main pane (Task detail / Wiki / DailyTask page body);
// it has no synthetic cursor either — it joins the Tab cycle and is navigated by
// native focus / clicks. The Todo board's Main pane stays `board` (it has a
// roving cursor). So the logical "Main pane" maps to `board` OR `main`.
export type Region =
  | "board"
  | "main"
  | "timeline"
  | "daily-task"
  | "composer"
  | "comments"
  // The right-column comment composer — its own Tab stop, mirroring how the
  // center timeline's list (`timeline`) and its input (`composer`) are separate.
  | "comment-composer";

// The logical outcome of a single key press, decoupled from how it's carried
// out. `none` means "not consumed" (the dispatcher returns false and the key
// propagates); every other action is consumed (returns true). `consume` is a
// consumed no-op (e.g. a clamped arrow, or an edit key on a read-only / system
// line). The confirm-bearing actions (delete*) carry only the target — the
// executor owns the confirm-dialog prompt and the title lookup.
export type KeyAction =
  | { type: "none" }
  | { type: "consume" }
  | { type: "toggleHelp" }
  | { type: "crossPane"; dir: 1 | -1 }
  | { type: "setBoardCursor"; id: string }
  | { type: "moveKanbanCursor"; id: string | null; row: number }
  | { type: "setTimelineCursor"; id: string }
  | { type: "setDailyTaskCursor"; id: string }
  | { type: "setCommentCursor"; id: string }
  | { type: "editLog"; id: string }
  | { type: "openNoteReply"; id: string }
  | { type: "removeNote"; id: string }
  | { type: "removeNoteReply"; parentId: string; id: string }
  | { type: "removeSystemLog"; id: string }
  | { type: "openDailyTask"; id: string }
  | { type: "toggleDailyTaskDone"; id: string }
  | { type: "toggleDailyTaskStar"; id: string }
  | { type: "deleteDailyTask"; id: string }
  | { type: "editComment"; id: string }
  | { type: "openCommentReply"; id: string }
  | { type: "removeComment"; id: string }
  | { type: "removeCommentReply"; parentId: string; id: string }
  | { type: "removeSystemComment"; id: string }
  | { type: "changeStatus"; id: string; status: Status }
  | {
      type: "moveCard";
      id: string;
      status: Status;
      before: string | null;
      after: string | null;
    }
  | { type: "toggleDone"; id: string }
  | { type: "toggleStar"; id: string }
  | { type: "openDetail"; id: string }
  | { type: "deleteItem"; id: string }
  | { type: "openMenu"; kind: "status" | "horizon" }
  | { type: "editItem"; id: string }
  | { type: "toggleExpand"; id: string };

// `reveal` is the "first arrow after a click (ring off) or after Esc (pane
// blurred)" side effect: un-blur the pane AND arm the cursor ring. It is applied
// regardless of the action — when a cursor is retained the action is `consume`
// (reveal in place); otherwise the region handler also seeds the cursor.
export interface KeyDecision {
  reveal: boolean;
  action: KeyAction;
}

// A flat snapshot of everything the decision reads — the hook fills it from its
// live refs (cursors / orders) and its ref-reading visibility helpers, so the
// function itself touches neither DOM nor refs.
export interface KeySnapshot {
  region: Region;
  settingsOpen: boolean;
  showHelp: boolean;
  paneFocusHidden: boolean;
  cursorVisible: boolean;
  // Region on-screen flags (the hook's `*Visible()` helpers, already evaluated).
  boardVisible: boolean;
  timelineVisible: boolean;
  dailyTaskVisible: boolean;
  commentsVisible: boolean;
  mainOverlayVisible: boolean;
  // Per-region cursor ids.
  boardCursorId: string | null;
  timelineCursorId: string | null;
  dailyTaskCursorId: string | null;
  commentCursorId: string | null;
  // Board.
  view: View;
  boardOrder: string[];
  kanbanGrid: string[][];
  kanbanRowMemo: number;
  // Sub-pane lists (full shapes — note vs reply / comment vs reply routing).
  timeline: LogEntry[];
  dailyTaskIds: string[];
  // Comment entries interleaved with system milestones; both are cursor stops.
  comments: EntryLog[];
  commentsReadOnly: boolean;
}

// The key + modifier the decision needs. The caller passes the raw `e.key`; the
// function normalizes it like the registry (single chars lower-cased).
export interface KeyInput {
  key: string;
  shiftKey: boolean;
}

const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

// The per-region retained-cursor field the reveal step reads — `null` for the
// regions with no synthetic cursor (main / the composers).
type CursorField =
  | "boardCursorId"
  | "timelineCursorId"
  | "dailyTaskCursorId"
  | "commentCursorId";
const RETAINED_CURSOR: Record<Region, CursorField | null> = {
  board: "boardCursorId",
  main: null,
  timeline: "timelineCursorId",
  "daily-task": "dailyTaskCursorId",
  composer: null,
  comments: "commentCursorId",
  "comment-composer": null,
};

// One linear-list ↑/↓ step, shared by every 1-D cursor region (timeline, daily
// tasks, comments, board List). At a boundary stop the arrow crosses into the
// neighboring pane when that side has one (`crossUp` / `crossDown`); otherwise
// it clamps (consumed). Returns null when `key` is not a vertical arrow.
function linearArrowAction(
  ids: string[],
  cur: string | null,
  key: string,
  opts: {
    crossUp?: boolean;
    crossDown?: boolean;
    setCursor:
      | "setBoardCursor"
      | "setTimelineCursor"
      | "setDailyTaskCursor"
      | "setCommentCursor";
  },
): KeyAction | null {
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  const dir = key === "ArrowDown" ? 1 : -1;
  if (opts.crossDown && cur && dir === 1 && ids[ids.length - 1] === cur)
    return { type: "crossPane", dir: 1 };
  if (opts.crossUp && cur && dir === -1 && ids[0] === cur)
    return { type: "crossPane", dir: -1 };
  const next = nextCursor(ids, cur, dir);
  return next ? { type: opts.setCursor, id: next } : { type: "consume" };
}

// The shared single-key command set of a threaded (entry + replies) line: `e`
// edits, `r` replies, `#`/Delete removes. The caller hands the region-specific
// action per slot (`consume` where a slot is disabled — e.g. editing a system
// line); any other key is not consumed.
function threadKeyAction(
  key: string,
  acts: { edit: KeyAction; reply: KeyAction; remove: KeyAction },
): KeyAction {
  switch (key) {
    case "e":
      return acts.edit;
    case "r":
      return acts.reply;
    case "#":
    case "Delete":
      return acts.remove;
    default:
      return { type: "none" };
  }
}

// Decide what a single, unmodified key press does against the active region's
// cursor. Pure: no DOM, no refs, no React. Mirrors the former `handleItemKey`
// body exactly (the executor performs the effects + confirm dialogs).
export function decideItemKeyAction(
  snap: KeySnapshot,
  input: KeyInput,
): KeyDecision {
  // Normalize like the registry: single chars lower-cased, named keys kept.
  const key = input.key.length === 1 ? input.key.toLowerCase() : input.key;

  // Settings fully owns the keyboard while open (it hides the cursor panes and
  // traps Tab) — return `none` so its own buttons keep normal activation.
  if (snap.settingsOpen) return { reveal: false, action: { type: "none" } };
  // Bare `?` toggles the cheat sheet from anywhere outside a text field; it also
  // closes it from within. Region-agnostic, handled before the per-region branches.
  if (key === "?") return { reveal: false, action: { type: "toggleHelp" } };
  // With the help sheet open, no other single key reaches the pane behind it.
  if (snap.showHelp) return { reveal: false, action: { type: "none" } };

  // First arrow after a mouse click (ring off) or after Esc (pane blurred):
  // restore the pane highlight AND arm the ring, revealing the active region's
  // retained cursor IN PLACE (no move). Only when there's a cursor to reveal;
  // otherwise fall through so the region handler seeds it to an end.
  let reveal = false;
  if (ARROWS.has(key) && (snap.paneFocusHidden || !snap.cursorVisible)) {
    reveal = true;
    const field = RETAINED_CURSOR[snap.region];
    const retained = field ? snap[field] : null;
    if (retained != null) return { reveal, action: { type: "consume" } }; // reveal in place
  }
  // Attach the (possibly set) reveal flag to every action below.
  const out = (action: KeyAction): KeyDecision => ({ reveal, action });

  // --- Composer regions (focus is in an editable composer) ------------------
  // Focus is in an editable element here (the center capture composer OR the
  // right-column comment composer), so the dispatcher's gate keeps single keys
  // out — nothing to do (Tab / ↑-exit are handled in the hook).
  if (snap.region === "composer" || snap.region === "comment-composer")
    return out({ type: "none" });

  // --- Main pane on an overlay route (Task detail / Wiki / DailyTask page) -----
  // No synthetic cursor — native focus / clicks drive it. The only command is
  // the vertical crossing: ↓ drops into the Sub pane; ↑ clamps (Main is the top).
  if (snap.region === "main") {
    if (!snap.mainOverlayVisible) return out({ type: "none" });
    if (key === "ArrowDown") return out({ type: "crossPane", dir: 1 });
    if (key === "ArrowUp") return out({ type: "consume" }); // clamp
    return out({ type: "none" });
  }

  // --- Timeline region (activity-log entries) -------------------------------
  if (snap.region === "timeline") {
    if (!snap.timelineVisible) return out({ type: "none" });
    const tl = snap.timeline;
    // Notes + their replies, flattened so each reply is its own cursor stop.
    const ids = flattenTimelineOrder(tl);
    const cur = snap.timelineCursorId;
    // At the bottom stop, ↓ crosses down into the Composer; at the top stop, ↑
    // crosses up into the Main pane. A no-op cross just clamps (key consumed).
    const arrow = linearArrowAction(ids, cur, key, {
      crossUp: true,
      crossDown: true,
      setCursor: "setTimelineCursor",
    });
    if (arrow) return out(arrow);
    if (!cur) return out({ type: "none" });
    const entry = tl.find((en) => en.id === cur);
    if (entry) {
      // A note (or system line) is focused. `e` / `r` apply to user notes only —
      // system lines are immutable as to editing, so those no-op (still consumed).
      // Delete works on both: a user note via `removeNote`, a system milestone via
      // `removeSystemLog` (SPEC#timeline).
      return out(
        threadKeyAction(
          key,
          entry.kind === "activity"
            ? {
                edit: { type: "editLog", id: cur },
                reply: { type: "openNoteReply", id: cur },
                remove: { type: "removeNote", id: cur },
              }
            : {
                edit: { type: "consume" },
                reply: { type: "consume" },
                remove: { type: "removeSystemLog", id: cur },
              },
        ),
      );
    }
    // Otherwise the cursor is on a reply — find the note that owns it and act on
    // it (`e` edits the reply inline, `r` opens the owning note's composer, delete
    // removes the reply).
    const parent = tl.find(
      (en) => en.kind === "activity" && en.replies?.some((r) => r.id === cur),
    );
    if (!parent) return out({ type: "none" });
    return out(
      threadKeyAction(key, {
        edit: { type: "editLog", id: cur },
        reply: { type: "openNoteReply", id: parent.id },
        remove: { type: "removeNoteReply", parentId: parent.id, id: cur },
      }),
    );
  }

  // --- DailyTasks region ------------------------------------------------------
  if (snap.region === "daily-task") {
    if (!snap.dailyTaskVisible) return out({ type: "none" });
    const ids = snap.dailyTaskIds;
    const cur = snap.dailyTaskCursorId;
    // Daily tasks is the top of the right column: ↓ at the last row crosses down
    // into Comments (off a detail page; on the board it just clamps, nothing
    // below), and ↑ at the top clamps. Otherwise move within the list.
    const arrow = linearArrowAction(ids, cur, key, {
      crossDown: true,
      setCursor: "setDailyTaskCursor",
    });
    if (arrow) return out(arrow);
    if (!cur) return out({ type: "none" });
    switch (key) {
      case "Enter":
      case "o":
        return out({ type: "openDailyTask", id: cur });
      case "x":
        return out({ type: "toggleDailyTaskDone", id: cur });
      case "*":
        return out({ type: "toggleDailyTaskStar", id: cur });
      case "#":
      case "Delete":
        return out({ type: "deleteDailyTask", id: cur });
      default:
        return out({ type: "none" });
    }
  }

  // --- Comments region (item detail / dailyTask / wiki Comments pane) ----------
  if (snap.region === "comments") {
    if (!snap.commentsVisible) return out({ type: "none" });
    const cs = snap.comments;
    // Comments + their replies, flattened so each reply is its own cursor stop.
    const ids = flattenCommentOrder(cs);
    const cur = snap.commentCursorId;
    // Comments sits in the right column between Daily tasks and its own composer:
    // ↓ at the bottom stop crosses down into the comment composer, ↑ at the top
    // stop crosses up into Daily tasks. A no-op cross just clamps.
    const arrow = linearArrowAction(ids, cur, key, {
      crossUp: true,
      crossDown: true,
      setCursor: "setCommentCursor",
    });
    if (arrow) return out(arrow);
    if (!cur) return out({ type: "none" });
    // Read-only routes (archived item) consume edit/reply/delete but no-op.
    if (snap.commentsReadOnly)
      return out(
        threadKeyAction(key, {
          edit: { type: "consume" },
          reply: { type: "consume" },
          remove: { type: "consume" },
        }),
      );
    // A top-level entry is focused (ids are unique across comments and replies).
    // A system milestone is immutable as to editing — `e` / `r` no-op (consumed);
    // delete removes it from this entity's log via `removeSystemComment`. A user
    // comment gets the full set: `e` edits, `r` replies, delete removes it.
    const top = cs.find((c) => c.id === cur);
    if (top) {
      return out(
        threadKeyAction(
          key,
          top.kind === "system"
            ? {
                edit: { type: "consume" },
                reply: { type: "consume" },
                remove: { type: "removeSystemComment", id: cur },
              }
            : {
                edit: { type: "editComment", id: cur },
                reply: { type: "openCommentReply", id: cur },
                remove: { type: "removeComment", id: cur },
              },
        ),
      );
    }
    // Otherwise the cursor is on a reply — find the comment that owns it. `r`
    // opens that owning comment's composer (replies are one level deep; system
    // milestones carry none, so they never own the cursor here).
    const parent = cs.find(
      (c) => c.kind !== "system" && (c.replies ?? []).some((r) => r.id === cur),
    );
    if (!parent) return out({ type: "none" });
    return out(
      threadKeyAction(key, {
        edit: { type: "editComment", id: cur },
        reply: { type: "openCommentReply", id: parent.id },
        remove: { type: "removeCommentReply", parentId: parent.id, id: cur },
      }),
    );
  }

  // --- Board region ---------------------------------------------------------
  if (!snap.boardVisible) return out({ type: "none" });
  const cur = snap.boardCursorId;

  // Kanban is a 2-D grid: arrows navigate (with remembered vertical index),
  // Shift+arrows carry the card across status columns / reorder it in place.
  if (snap.view === "kanban") {
    const grid = snap.kanbanGrid;
    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "ArrowLeft" ||
      key === "ArrowRight"
    ) {
      if (input.shiftKey) {
        if (!cur) return out({ type: "none" });
        const pos = findKanbanPos(grid, cur);
        if (!pos) return out({ type: "none" });
        if (key === "ArrowLeft" || key === "ArrowRight") {
          // Move the card to the previous / next status column (cursor follows).
          const to = pos.col + (key === "ArrowRight" ? 1 : -1);
          if (to >= 0 && to < STATUS_ORDER.length)
            return out({
              type: "changeStatus",
              id: cur,
              status: STATUS_ORDER[to],
            });
          return out({ type: "consume" });
        }
        // Reorder within the column: hop over the neighbor above / below.
        const colIds = grid[pos.col];
        const status = STATUS_ORDER[pos.col];
        if (key === "ArrowUp" && pos.row > 0)
          return out({
            type: "moveCard",
            id: cur,
            status,
            before: colIds[pos.row - 1],
            after: null,
          });
        if (key === "ArrowDown" && pos.row < colIds.length - 1)
          return out({
            type: "moveCard",
            id: cur,
            status,
            before: null,
            after: colIds[pos.row + 1],
          });
        return out({ type: "consume" });
      }
      const dir =
        key === "ArrowDown"
          ? "down"
          : key === "ArrowUp"
            ? "up"
            : key === "ArrowLeft"
              ? "left"
              : "right";
      const moved = kanbanMove(grid, cur, dir, snap.kanbanRowMemo);
      return out({ type: "moveKanbanCursor", id: moved.id, row: moved.row });
    }
    // Card actions (no inline rename on a card — `e`/Enter open the detail).
    if (!cur) return out({ type: "none" });
    switch (key) {
      case "x":
        return out({ type: "toggleDone", id: cur });
      case "*":
        return out({ type: "toggleStar", id: cur });
      case "o":
      case "e":
      case "Enter":
        return out({ type: "openDetail", id: cur });
      case "#":
      case "Delete":
        return out({ type: "deleteItem", id: cur });
      default:
        return out({ type: "none" });
    }
  }

  // List view: roving over the visual row order, with the Phase A/B keys.
  const order = snap.boardOrder;
  // At the last row, ↓ crosses down into the Sub pane; ↑ at the first row
  // clamps — the board is the top of the vertical stack.
  const arrow = linearArrowAction(order, cur, key, {
    crossDown: true,
    setCursor: "setBoardCursor",
  });
  if (arrow) return out(arrow);
  if (!cur) return out({ type: "none" });
  switch (key) {
    case "ArrowRight":
    case "ArrowLeft":
      // List: expand / collapse the subtree.
      return out({ type: "toggleExpand", id: cur });
    case "x":
      return out({ type: "toggleDone", id: cur });
    case "s":
      // Open the status menu on the cursor row (roving ↑↓ / Enter / Esc).
      return out({ type: "openMenu", kind: "status" });
    case "v":
      // Open the horizon submenu (in the kebab) on the cursor row.
      return out({ type: "openMenu", kind: "horizon" });
    case "*":
      return out({ type: "toggleStar", id: cur });
    case "o":
      return out({ type: "openDetail", id: cur });
    case "Enter":
      // Shift+Enter opens the detail page; bare Enter renames in place.
      return out(
        input.shiftKey
          ? { type: "openDetail", id: cur }
          : { type: "editItem", id: cur },
      );
    case "e":
      return out({ type: "editItem", id: cur });
    case "#":
    case "Delete":
      return out({ type: "deleteItem", id: cur });
    default:
      return out({ type: "none" });
  }
}

// The route / layout flags every region-visibility predicate reads. The hook
// mirrors these into refs and builds this object at call time, so the predicate
// logic itself stays pure (no DOM, no refs) and node-testable.
export interface VisibilityFlags {
  overlayRoute: boolean;
  railMode: MainMode | null;
  boardCollapsed: boolean;
  archived: boolean;
  // The Cold lens — like `archived`, a restore-only full-screen view with no
  // roving board cursor (SPEC#layout).
  cold: boolean;
  view: View;
  subPaneCollapsed: boolean;
  dailyTasksVisible: boolean;
  settingsOpen: boolean;
  commentSurface: boolean;
  // The center Activity pane (timeline + composer) is mounted — Todo / Notes get
  // it from `railMode`; the Detail / Wiki / DailyTask overlay pages set this flag.
  timelineSurface: boolean;
  // The right-column Comments pane collapsed to its header bar (its own flag,
  // independent of the center Sub pane's `subPaneCollapsed`).
  commentsCollapsed: boolean;
  // The active surface is read-only (an archived item), so the comment composer
  // is omitted — its Tab stop drops out with it.
  commentsReadOnly: boolean;
}

// Is a region currently on screen + cursor-navigable, given the live flags? One
// pure router over the six per-region predicates (formerly inline callbacks in
// useKeyboardNavigation): the dispatcher / Tab cycle / vertical cross all gate on
// this.
export function regionVisible(flags: VisibilityFlags, r: Region): boolean {
  switch (r) {
    case "board":
      return (
        !flags.overlayRoute &&
        flags.railMode === "todo" &&
        !flags.boardCollapsed &&
        !flags.archived &&
        !flags.cold &&
        (flags.view === "list" || flags.view === "kanban")
      );
    case "main":
      // The overlay-route Main pane is on screen whenever any overlay route is up
      // and Settings isn't covering it.
      return flags.overlayRoute && !flags.settingsOpen;
    case "timeline": {
      if (flags.subPaneCollapsed) return false;
      // The center Activity pane now shows on the Detail / Wiki / DailyTask overlay
      // pages too (SPEC#layout), so it's visible on any timeline surface.
      if (flags.overlayRoute) return flags.timelineSurface;
      if (flags.railMode === "notes") return true;
      if (flags.railMode === "todo") {
        const maximized =
          (flags.view !== "list" || flags.archived || flags.cold) &&
          !flags.boardCollapsed;
        return !maximized;
      }
      return false;
    }
    case "composer":
      // The capture composer sits at the foot of the center Activity pane, so it's
      // a focus target wherever that pane shows: Todo / Notes, AND the Detail /
      // Wiki / DailyTask pages. (The right-column comment composer is part of the
      // Comments region, not this one.)
      return (
        !flags.subPaneCollapsed &&
        (flags.overlayRoute
          ? flags.timelineSurface
          : flags.railMode === "todo" || flags.railMode === "notes")
      );
    case "comments":
      // Comments lives in the right column beside the Daily tasks list, so it's on
      // screen only while that column is up (toggling Daily tasks off hides both)
      // and the pane isn't collapsed to its own header bar.
      return (
        flags.commentSurface &&
        !flags.commentsCollapsed &&
        flags.dailyTasksVisible
      );
    case "comment-composer":
      // The comment composer sits at the foot of the Comments pane — same on-screen
      // gate, minus the read-only surfaces (archived items omit the composer).
      return (
        flags.commentSurface &&
        !flags.commentsCollapsed &&
        flags.dailyTasksVisible &&
        !flags.commentsReadOnly
      );
    case "daily-task":
      return flags.dailyTasksVisible && !flags.settingsOpen;
  }
}

// The logical panes Tab / Shift+Tab cycle, in fixed order. Main is `board` on the
// Todo route, `main` on an overlay route; the center Sub pane is always the
// `timeline` now, with its `composer` below. On an overlay route the right column
// adds `comments` after `daily-task`. The hook filters this by `regionVisible`
// before cycling, so absent panes (e.g. no Comments off a detail page) drop out.
export function cycleOrder(overlayRoute: boolean): Region[] {
  return overlayRoute
    ? [
        "main",
        "timeline",
        "composer",
        "daily-task",
        "comments",
        "comment-composer",
      ]
    : ["board", "timeline", "composer", "daily-task"];
}

// Pick the next pane in the Tab cycle (with wrap). `visible` is the on-screen
// subset of `cycleOrder` in order; `dir` +1 = Tab, -1 = Shift+Tab. Returns null
// when there are <2 panes to cycle (the hook stands down and lets Tab through).
// When `current` isn't in the visible set, a Tab lands on the last pane and a
// Shift+Tab on the first (matching a fresh entry from a blurred state).
export function pickCyclePane(
  visible: Region[],
  current: Region,
  dir: 1 | -1,
): Region | null {
  if (visible.length < 2) return null;
  const idx = visible.indexOf(current);
  const base = idx < 0 ? (dir === 1 ? visible.length - 1 : 0) : idx;
  return visible[(base + dir + visible.length) % visible.length];
}

// The vertical stack ↑/↓ crosses through, given the region the cursor is in.
// There are two stacks: the CENTER column — Main ↔ Timeline ↔ Composer (uniform
// across routes now that the center Sub pane is always the timeline) — and, in the
// right pane, Daily tasks ↔ Comments ↔ comment-composer. `region` picks which one
// the crossing walks; the hook filters the result by `regionVisible`, so absent
// panes (e.g. Comments off a detail page) drop out and the ends just clamp. The
// Kanban grid is 2-D, so the board handler drives its own crossing.
const RIGHT_COLUMN: Region[] = ["daily-task", "comments", "comment-composer"];
export function crossColumn(overlayRoute: boolean, region: Region): Region[] {
  if (RIGHT_COLUMN.includes(region)) return RIGHT_COLUMN;
  return overlayRoute
    ? ["main", "timeline", "composer"]
    : ["board", "timeline", "composer"];
}

// Pick the pane above / below the current one in the vertical column. Unlike the
// Tab cycle this does NOT wrap: returns null at the top/bottom clamp, or when the
// current pane isn't in the visible column (the hook then leaves focus put).
export function pickCrossPane(
  visible: Region[],
  current: Region,
  dir: 1 | -1,
): Region | null {
  const i = visible.indexOf(current);
  if (i < 0) return null;
  return visible[i + dir] ?? null;
}

// What Escape does, by precedence: close the help overlay, else step back out of
// any detail/wiki/dailyTask/tag route (a history back), else "blur" the focused
// pane (dim the cue, keep the position), else pass through (already blurred → let
// Escape propagate). Settings (`#/settings`) is a route now and owns its own
// Escape close (SettingsScreen), so it is not special-cased here — on the
// Settings route Escape falls through to `blurPane`, harmless while SettingsScreen
// navigates back. The executor performs the matching side effect — including the
// DOM blur of any focused native control in the `blurPane` case.
export type BackAction =
  | { type: "closeHelp" }
  | { type: "backToBoard" }
  | { type: "blurPane" }
  | { type: "passthrough" };

export interface BackSnapshot {
  showHelp: boolean;
  hasOverlayRoute: boolean; // detailId || wikiName || dailyTaskId || tagName
  paneFocusHidden: boolean;
}

export function decideBack(snap: BackSnapshot): BackAction {
  if (snap.showHelp) return { type: "closeHelp" };
  if (snap.hasOverlayRoute) return { type: "backToBoard" };
  if (!snap.paneFocusHidden) return { type: "blurPane" };
  return { type: "passthrough" };
}
