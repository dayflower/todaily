import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useConfirm, useConfirmOpen } from "../contexts/ConfirmContext";
import {
  crossColumn,
  cycleOrder,
  decideBack,
  decideItemKeyAction,
  type KeySnapshot,
  pickCrossPane,
  pickCyclePane,
  type Region,
  regionVisible as regionVisiblePure,
  type VisibilityFlags,
} from "../domain/keyboardDispatch";
import {
  flattenCommentOrder,
  flattenTimelineOrder,
} from "../domain/navigation";
import type { Filters } from "../domain/selectors";
import type {
  DailyTask,
  EntryLog,
  Horizon,
  LogEntry,
  MainMode,
  Status,
  TodoItem,
  View,
} from "../domain/types";
import { ShortcutId } from "../lib/shortcuts";
import { useKeybindings } from "../lib/useKeybindings";
import { useCursorResolve } from "./useCursorResolve";

// `Region` is owned by the pure dispatcher (keyboardDispatch.ts); re-export it so
// App imports the keyboard vocabulary from this hook.
export type { Region };

// The full keyboard-navigation state machine, lifted out of App
// so the renderer stays a thin orchestrator. It owns the region / cursor state,
// every mirror ref the window-level dispatcher reads, the Layer-1 (modifier) +
// Layer-2 (single-key) dispatchers, pane cycling / crossing, and all the cursor
// re-resolve / scroll / focus-tracking / route-settle effects. App passes in the
// live derived orders, the data-hook mirrors (`itemsRef` / `dailyTasksRef`), the
// route / layout flags, and the action callbacks it owns (App stays the only
// mutation owner — this hook only *calls* the passed-in mutators).
export interface UseKeyboardNavigationArgs {
  // Derived board / sub-pane orders & lists (live each render, from
  // useBoardDerivations). The `*Order` ones drive the cursor re-resolve effects;
  // the raw lists are mirrored into refs the dispatcher reads.
  boardOrder: string[];
  boardCursorOrder: string[];
  kanbanGridIds: string[][];
  visibleTimeline: LogEntry[];
  timelineOrder: string[];
  dailyTaskOrder: string[];
  commentOrder: string[];
  activeComments: EntryLog[];
  // Data mirrors owned by the day-scoped data hook (App passes the refs so the
  // dispatcher reads the current record / snapshots for confirms).
  itemsRef: MutableRefObject<TodoItem[]>;
  dailyTasksRef: MutableRefObject<DailyTask[]>;
  // The board cursor stays App-owned (the data hook's quickAdd, constructed
  // before this hook, seeds it) — passed in as state + setter (plan §135 note).
  cursorId: string | null;
  setCursorId: Dispatch<SetStateAction<string | null>>;
  // Route / layout flags (live values; the hook mirrors them into its own refs
  // so the once-bound window listeners read fresh state without a stale closure).
  railMode: MainMode | null;
  view: View;
  archived: boolean;
  // The Cold lens — a restore-only full-screen view (like `archived`), so the
  // board region carries no roving cursor while it's up.
  cold: boolean;
  boardCollapsed: boolean;
  subPaneCollapsed: boolean;
  dailyTasksVisible: boolean;
  settingsOpen: boolean;
  showHelp: boolean;
  overlayRoute: boolean;
  commentSurface: boolean;
  // The center Activity pane is mounted (Detail / Wiki / DailyTask pages set this).
  timelineSurface: boolean;
  // The right-column Comments pane is collapsed to its header bar (its own flag).
  commentsCollapsed: boolean;
  commentsReadOnly: boolean;
  detailId: string | null;
  dailyTaskId: string | null;
  wikiName: string | null;
  tagName: string | null;
  // Layer-2 mutators (item / dailyTask) the dispatcher routes single keys to.
  // Note / comment deletion isn't here: the keyboard delete shortcut arms the
  // cursor line's inline delete control, which owns the removal (shared with the
  // mouse path) — see the `remove*` cases in handleItemKey.
  changeStatus: (id: string, status: Status) => void;
  moveCard: (
    id: string,
    toStatus: Status,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  toggleDone: (id: string) => void;
  toggleStar: (id: string) => void;
  openDetail: (id: string) => void;
  deleteItem: (id: string) => void;
  toggleExpand: (id: string) => void;
  openDailyTask: (id: string) => void;
  toggleDailyTaskDone: (id: string) => void;
  toggleDailyTaskStar: (id: string) => void;
  deleteDailyTask: (id: string) => void;
  // Layer-1 shortcuts + navigation (App-owned).
  selectMode: (m: MainMode) => void;
  changeView: (v: View) => void;
  cycleHorizon: (dir: 1 | -1) => void;
  selectHorizon: (h: Horizon) => void;
  toggleBottom: () => void;
  toggleDailyTasks: () => void;
  focusComposer: () => void;
  quickAdd: () => Promise<void>;
  newDailyTask: () => void;
  newWikiPage: () => void;
  openSettings: () => void;
  togglePalette: () => void;
  endOfDay: () => void;
  backToBoard: () => void;
  goBack: () => void;
  goForward: () => void;
  // Shared App-owned state the dispatcher touches (kept in App because other
  // surfaces own / consume them).
  setEditingItemId: (id: string | null) => void;
  setShowHelp: Dispatch<SetStateAction<boolean>>;
  setBoardCollapsed: Dispatch<SetStateAction<boolean>>;
  setArchived: Dispatch<SetStateAction<boolean>>;
  setFilters: Dispatch<SetStateAction<Filters>>;
  lastBoardView: MutableRefObject<View>;
}

export interface KeyboardNavigation {
  region: Region;
  activeRegion: Region | null;
  cursorRegion: Region | null;
  timelineCursorId: string | null;
  dailyTaskCursorId: string | null;
  commentCursorId: string | null;
  commentEditingId: string | null;
  setCommentEditingId: (id: string | null) => void;
  commentReplyingId: string | null;
  setCommentReplyingId: (id: string | null) => void;
  editingLogId: string | null;
  setEditingLogId: (id: string | null) => void;
  replyingLogId: string | null;
  setReplyingLogId: (id: string | null) => void;
  menuSignal: { id: string; kind: "status" | "horizon"; n: number } | null;
  cursorToBoard: (id: string) => void;
  cursorToTimeline: (id: string) => void;
  cursorToComment: (id: string) => void;
  composerArrowUp: () => void;
  composerFocused: () => void;
  /** ↑ at the comment composer's top: jump to the newest comment (Comments region). */
  commentComposerArrowUp: () => void;
  /** Focus entering the comment composer: settle on the Comments region. */
  commentComposerFocused: () => void;
  /** Dispatch a Layer-1 action by id — also the ⌘K palette's internal-command runner. */
  runShortcut: (id: string) => void;
}

// Arm the cursor line's inline delete control (the Delete shortcut's target):
// find the resting trash button the line marks with `data-inline-delete` (scoped
// to the line by its `data-*-cursor-id`) and click it. The control then owns
// confirm/cancel — Enter confirms, Escape cancels — shared with the mouse path,
// so the keyboard never performs the deletion itself. The cursored line is always
// mounted (and scrolled into view), so the button is present, mirroring how the
// cursor-scroll effects below resolve the same `data-*-cursor-id` attributes.
function armInlineDelete(cursorAttr: string, id: string): void {
  document
    .querySelector<HTMLElement>(`[${cursorAttr}="${id}"] [data-inline-delete]`)
    ?.click();
}

export function useKeyboardNavigation(
  args: UseKeyboardNavigationArgs,
): KeyboardNavigation {
  const {
    boardOrder,
    boardCursorOrder,
    kanbanGridIds,
    visibleTimeline,
    timelineOrder,
    dailyTaskOrder,
    commentOrder,
    activeComments,
    itemsRef,
    dailyTasksRef,
    cursorId,
    setCursorId,
    railMode,
    view,
    archived,
    cold,
    boardCollapsed,
    subPaneCollapsed,
    dailyTasksVisible,
    settingsOpen,
    showHelp,
    overlayRoute,
    commentSurface,
    timelineSurface,
    commentsCollapsed,
    commentsReadOnly,
    detailId,
    dailyTaskId,
    wikiName,
    tagName,
    changeStatus,
    moveCard,
    toggleDone,
    toggleStar,
    openDetail,
    deleteItem,
    toggleExpand,
    openDailyTask,
    toggleDailyTaskDone,
    toggleDailyTaskStar,
    deleteDailyTask,
    selectMode,
    changeView,
    cycleHorizon,
    selectHorizon,
    toggleBottom,
    toggleDailyTasks,
    focusComposer,
    quickAdd,
    newDailyTask,
    newWikiPage,
    openSettings,
    togglePalette,
    endOfDay,
    backToBoard,
    goBack,
    goForward,
    setEditingItemId,
    setShowHelp,
    setBoardCollapsed,
    setArchived,
    setFilters,
    lastBoardView,
  } = args;

  // The active keyboard region (Phase C): which pane the single-key cursor
  // commands act on. Tab / Shift+Tab cycle the visible panes; a pointer landing
  // on a pane also makes it active. Each region keeps its own cursor id below.
  const [region, setRegion] = useState<Region>("board");
  // The "blurred" visual state: when true the focused pane's underline AND every
  // cursor ring render inactive, but `region` and each cursor id are RETAINED —
  // Esc dims the cue while keeping where the keyboard is; Tab un-hides and moves.
  const [paneFocusHidden, setPaneFocusHidden] = useState(false);
  // Whether the active region's cursor ring is shown. Focusing a pane — by click
  // or by Tab — leaves the ring OFF; only the first ↑/↓ (or an arrow-crossing into
  // the pane) arms it. Tab merely seeds the cursor so that first arrow reveals it
  // in place.
  const [cursorVisible, setCursorVisible] = useState(false);
  const [timelineCursorId, setTimelineCursorId] = useState<string | null>(null);
  const [dailyTaskCursorId, setDailyTaskCursorId] = useState<string | null>(
    null,
  );
  // The cursor over the active overlay route's comment list (item / dailyTask /
  // wiki); an id, so it survives adds/removes. `null` until the first arrow.
  const [commentCursorId, setCommentCursorId] = useState<string | null>(null);
  // The comment / reply the `e` key opened for inline edit (mirrors editingLogId
  // for the timeline). The page's CommentLine clears it via onCommentEditingDone.
  const [commentEditingId, setCommentEditingId] = useState<string | null>(null);
  // The top-level comment whose reply composer the `r` key opened. The page's
  // CommentLine clears it via onCommentReplyingDone when the composer closes.
  const [commentReplyingId, setCommentReplyingId] = useState<string | null>(
    null,
  );
  // The timeline entry the `e` key opened for inline edit (user entries only),
  // mirroring the board's `editingItemId`.
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  // The note whose reply composer the `r` key opened (user entries only),
  // mirroring commentReplyingId. The LogBubble clears it via onReplyingLogDone.
  const [replyingLogId, setReplyingLogId] = useState<string | null>(null);
  // Keyboard menu open signal (Phase B): `s` / `v` open the cursor row's status
  // menu / horizon submenu. A monotonic `n` lets the control re-open on a repeat.
  const [menuSignal, setMenuSignal] = useState<{
    id: string;
    kind: "status" | "horizon";
    n: number;
  } | null>(null);

  // Live mirrors of the board state so the keyboard dispatcher reads the current
  // mode / view without a stale closure (it binds once via a ref).
  const railModeRef = useRef(railMode);
  railModeRef.current = railMode;
  const viewRef = useRef(view);
  viewRef.current = view;
  // Mirrors for the keyboard cursor dispatcher (Layer 2): it binds once via a ref
  // and reads the live cursor / board-visibility / row order without a stale
  // closure. The order refs are assigned from props just below.
  const cursorIdRef = useRef(cursorId);
  cursorIdRef.current = cursorId;
  const archivedRef = useRef(archived);
  archivedRef.current = archived;
  const coldRef = useRef(cold);
  coldRef.current = cold;
  const boardCollapsedRef = useRef(boardCollapsed);
  boardCollapsedRef.current = boardCollapsed;
  const boardOrderRef = useRef<string[]>([]);
  const prevBoardOrderRef = useRef<string[]>([]);
  // Phase C: the active region + each pane's cursor, plus the order/visibility
  // mirrors the dispatcher reads.
  const regionRef = useRef(region);
  regionRef.current = region;
  const paneFocusHiddenRef = useRef(paneFocusHidden);
  paneFocusHiddenRef.current = paneFocusHidden;
  const cursorVisibleRef = useRef(cursorVisible);
  cursorVisibleRef.current = cursorVisible;
  // The region to *render* the pane underline for: `null` while blurred (Esc), so
  // every underline check reads `activeRegion === X` and dims in one move without
  // losing the retained `region`.
  const activeRegion: Region | null = paneFocusHidden ? null : region;
  // The region to *render* the item cursor ring for: additionally `null` until the
  // ring is armed (a click focuses the pane but leaves the ring off until ↑/↓).
  const cursorRegion: Region | null =
    paneFocusHidden || !cursorVisible ? null : region;
  const timelineCursorIdRef = useRef(timelineCursorId);
  timelineCursorIdRef.current = timelineCursorId;
  const dailyTaskCursorIdRef = useRef(dailyTaskCursorId);
  dailyTaskCursorIdRef.current = dailyTaskCursorId;
  const commentCursorIdRef = useRef(commentCursorId);
  commentCursorIdRef.current = commentCursorId;
  // The active overlay route's comment list, plus whether ANY full-page overlay
  // route is up — mirrored from props so the dispatcher / visibility helpers read
  // them via a stable ref.
  const commentsRef = useRef<EntryLog[]>(activeComments);
  const commentsReadOnlyRef = useRef(commentsReadOnly);
  // Whether the active route is a comment-bearing surface (item / dailyTask / wiki).
  const commentSurfaceRef = useRef(commentSurface);
  // Whether the center Activity pane is mounted (Todo / Notes, or a detail page).
  const timelineSurfaceRef = useRef(timelineSurface);
  timelineSurfaceRef.current = timelineSurface;
  // Whether the right-column Comments pane is collapsed to its header bar.
  const commentsCollapsedRef = useRef(commentsCollapsed);
  commentsCollapsedRef.current = commentsCollapsed;
  const overlayRouteRef = useRef(overlayRoute);
  const prevCommentOrderRef = useRef<string[]>([]);
  // `visibleTimeline` drives the panes AND the keyboard-cursor refs/order, so
  // hidden lines are unreachable.
  const timelineRef = useRef<LogEntry[]>(visibleTimeline);
  timelineRef.current = visibleTimeline;
  const subPaneCollapsedRef = useRef(subPaneCollapsed);
  subPaneCollapsedRef.current = subPaneCollapsed;
  const dailyTasksVisibleRef = useRef(dailyTasksVisible);
  dailyTasksVisibleRef.current = dailyTasksVisible;
  const settingsOpenRef = useRef(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  // The help overlay traps Tab itself, so pane cycling must stand down while it's
  // open — read live by `cyclePane` in the capture phase.
  const showHelpRef = useRef(showHelp);
  showHelpRef.current = showHelp;
  // The confirm dialog (replacing window.confirm) also traps Tab, so cyclePane
  // stands down while it's up — same rationale as showHelp / settingsOpen.
  const confirm = useConfirm();
  const confirmOpen = useConfirmOpen();
  const confirmOpenRef = useRef(confirmOpen);
  confirmOpenRef.current = confirmOpen;
  const boardCursorOrderRef = useRef<string[]>([]);
  const prevTimelineOrderRef = useRef<string[]>([]);
  const prevDailyTaskOrderRef = useRef<string[]>([]);
  const kanbanGridIdsRef = useRef<string[][]>([]);
  const kanbanRowMemoRef = useRef(0);

  // Mirror the derived board orders / comment state into the refs the keydown
  // dispatcher reads (assigned in render so a keystroke between render and effect
  // sees fresh data — never move these into a useEffect, plan pitfall #1).
  boardOrderRef.current = boardOrder;
  kanbanGridIdsRef.current = kanbanGridIds;
  boardCursorOrderRef.current = boardCursorOrder;
  commentsRef.current = activeComments;
  commentSurfaceRef.current = commentSurface;
  commentsReadOnlyRef.current = commentsReadOnly;
  overlayRouteRef.current = overlayRoute;

  // The single entry point for "this pane is now focused": set the active region
  // and clear the blurred state so the underline re-appears. It does NOT arm the
  // cursor ring — keyboard paths turn that on explicitly, pointer paths leave it off.
  const enterPane = useCallback((r: Region) => {
    setRegion(r);
    setPaneFocusHidden(false);
  }, []);

  // Pointer-driven cursor move: clicking a board item records where the click
  // landed (so the first ↑/↓ reveals the cursor there) AND makes the board the
  // active region — but leaves the ring OFF, since a click focuses the pane.
  const cursorToBoard = useCallback(
    (id: string) => {
      setCursorId(id);
      enterPane("board");
      setCursorVisible(false);
    },
    [enterPane, setCursorId],
  );

  // Clicking a timeline / comment line moves that pane's cursor onto the clicked
  // entry (or reply) and rings it right away — unlike the board, where a row click
  // also opens the detail page so the ring would only flash. Here the click is the
  // only intent, so the ring shows immediately (cursorVisible on), arming the
  // single-key commands (`e` / `r` / arrows) on the clicked line.
  const cursorToTimeline = useCallback(
    (id: string) => {
      setTimelineCursorId(id);
      enterPane("timeline");
      setCursorVisible(true);
    },
    [enterPane],
  );
  const cursorToComment = useCallback(
    (id: string) => {
      setCommentCursorId(id);
      enterPane("comments");
      setCursorVisible(true);
    },
    [enterPane],
  );

  // Open the cursor row's status menu (`s`) / horizon submenu (`v`) from the
  // keyboard (Phase B): bump the signal so the targeted control edge-detects it.
  const openCursorMenu = useCallback((kind: "status" | "horizon") => {
    const id = cursorIdRef.current;
    if (!id) return;
    setMenuSignal((prev) => ({ id, kind, n: (prev?.n ?? 0) + 1 }));
  }, []);

  // Snapshot the live route / layout flags the visibility predicates read. Built
  // from refs at call time so the pure `regionVisible` stays DOM/ref-free.
  const visibilityFlags = useCallback(
    (): VisibilityFlags => ({
      overlayRoute: overlayRouteRef.current,
      railMode: railModeRef.current,
      boardCollapsed: boardCollapsedRef.current,
      archived: archivedRef.current,
      cold: coldRef.current,
      view: viewRef.current,
      subPaneCollapsed: subPaneCollapsedRef.current,
      dailyTasksVisible: dailyTasksVisibleRef.current,
      settingsOpen: settingsOpenRef.current,
      commentSurface: commentSurfaceRef.current,
      timelineSurface: timelineSurfaceRef.current,
      commentsCollapsed: commentsCollapsedRef.current,
      commentsReadOnly: commentsReadOnlyRef.current,
    }),
    [],
  );
  // Which panes are currently on screen + cursor-navigable (the pure predicate,
  // fed the live flags). Kept as named callbacks so `handleItemKey`'s snapshot and
  // the Tab cycle / vertical cross read them via stable identities.
  const boardVisible = useCallback(
    () => regionVisiblePure(visibilityFlags(), "board"),
    [visibilityFlags],
  );
  const timelineVisible = useCallback(
    () => regionVisiblePure(visibilityFlags(), "timeline"),
    [visibilityFlags],
  );
  const dailyTasksRegionVisible = useCallback(
    () => regionVisiblePure(visibilityFlags(), "daily-task"),
    [visibilityFlags],
  );
  const commentsVisible = useCallback(
    () => regionVisiblePure(visibilityFlags(), "comments"),
    [visibilityFlags],
  );
  const mainOverlayVisible = useCallback(
    () => regionVisiblePure(visibilityFlags(), "main"),
    [visibilityFlags],
  );
  // Each region's visibility, keyed by region — read live (flags snapshot per
  // call), letting the dispatcher ask `regionVisible(r)` at key-press time.
  const regionVisible = useCallback(
    (r: Region): boolean => regionVisiblePure(visibilityFlags(), r),
    [visibilityFlags],
  );

  // Is the caret inside a list item of the focused editor? Tab there means
  // indent / outdent (Lexical owns it), so pane cycling must stand down.
  const caretInListItem = useCallback((): boolean => {
    const active = document.activeElement as HTMLElement | null;
    if (!active?.isContentEditable) return false;
    let node = window.getSelection()?.anchorNode ?? null;
    while (node && node !== active) {
      if (node instanceof HTMLElement && node.tagName === "LI") return true;
      node = node.parentNode;
    }
    return false;
  }, []);

  // The overlay-route Main pane's own focusable controls, in DOM order. Used for
  // intra-pane Tab traversal: walk these with Tab / Shift+Tab, stepping out to the
  // adjacent pane only at the ends. Controls in a NESTED `[data-pane]` (Comments /
  // Composer) are their own Tab stops, so they're excluded.
  const mainPaneTabbables = useCallback((): HTMLElement[] => {
    const root = document.querySelector<HTMLElement>('[data-pane="main"]');
    if (!root) return [];
    const sel =
      "a[href], button:not([disabled]), input:not([disabled]), " +
      "select:not([disabled]), textarea:not([disabled]), " +
      '[contenteditable="true"], [tabindex]';
    return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter((el) => {
      // Skip controls living in a nested pane (Comments / Composer).
      if (el.closest("[data-pane]") !== root) return false;
      if (el.getAttribute("tabindex") === "-1") return false; // opted out
      if (el.getClientRects().length === 0) return false; // not rendered
      return true;
    });
  }, []);

  // Seed a region's cursor to its first (top) or last (bottom) stop. Used when
  // *crossing* into a pane by arrow, where we always land at the edge nearest
  // where we came from; the `main` / `composer` panes carry no synthetic cursor.
  const seedRegionCursor = useCallback(
    (r: Region, end: "first" | "last") => {
      const pick = (ids: string[]) =>
        end === "first" ? ids[0] : ids[ids.length - 1];
      if (r === "board") {
        const id = pick(boardCursorOrderRef.current);
        if (id) setCursorId(id);
      } else if (r === "timeline") {
        const id = pick(flattenTimelineOrder(timelineRef.current));
        if (id) setTimelineCursorId(id);
      } else if (r === "daily-task") {
        const id = pick(dailyTasksRef.current.map((m) => m.id));
        if (id) setDailyTaskCursorId(id);
      } else if (r === "comments") {
        const id = pick(flattenCommentOrder(commentsRef.current));
        if (id) setCommentCursorId(id);
      }
    },
    [dailyTasksRef, setCursorId],
  );

  // Tab / Shift+Tab cycle the visible panes (Phase C). Runs in the hook's capture
  // phase, so it must release the focused editor (the composer is auto-focused) —
  // otherwise the next single key would type into it. Stands down (returns false)
  // when there are <2 panes to cycle, or the caret is in a list item.
  const cyclePane = useCallback(
    (dir: 1 | -1): boolean => {
      // A modal overlay owns Tab while it's up (it traps focus) — let Tab cycle
      // within it, not across the panes behind it.
      if (
        showHelpRef.current ||
        settingsOpenRef.current ||
        confirmOpenRef.current
      )
        return false;
      if (caretInListItem()) return false;
      // Intra-pane Tab on an overlay route: walk the Main pane's own focusables
      // in DOM order; only step OUT to the adjacent pane at the ends.
      if (overlayRouteRef.current && regionRef.current === "main") {
        const tabbables = mainPaneTabbables();
        if (tabbables.length > 0) {
          const active = document.activeElement as HTMLElement | null;
          const idx = active ? tabbables.indexOf(active) : -1;
          if (idx < 0) {
            // Focus isn't on a Main-pane control yet — land on the first (Tab) /
            // last (Shift+Tab) control.
            tabbables[dir === 1 ? 0 : tabbables.length - 1].focus();
            return true;
          }
          const nextIdx = idx + dir;
          if (nextIdx >= 0 && nextIdx < tabbables.length) {
            tabbables[nextIdx].focus();
            return true;
          }
          // Stepped off the first / last control — fall through to the pane cycle.
        }
      }
      // Tab cycles the four logical panes (Main / Sub / Composer / DailyTask); the
      // pure core picks the next visible one (with wrap), standing down when <2.
      const visible = cycleOrder(overlayRouteRef.current).filter(regionVisible);
      const next = pickCyclePane(visible, regionRef.current, dir);
      if (!next) return false;
      // Release the editor so subsequent single-key commands reach the cursor.
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      )
        active.blur();
      // A bare Tab when blurred (post-Esc) un-hides AND advances one pane.
      enterPane(next);
      // Tab focuses the pane (underline) but leaves the cursor ring OFF, matching
      // a pointer focus: the ring arms only on the first ↑/↓ (reveal-in-place at
      // the cursor seeded just below). Keyboard-only users still get a ring, one
      // arrow later, exactly where Tab parked the cursor.
      setCursorVisible(false);
      if (next === "composer") {
        focusComposer();
      } else if (next === "comment-composer") {
        // Tab into the right-column comment composer focuses its editor directly
        // (it carries its own `data-pane`, so `focusComposer`'s center-composer
        // path doesn't apply). The focusin handler settles the region.
        document
          .querySelector<HTMLElement>(
            '[data-pane="comment-composer"] [contenteditable="true"]',
          )
          ?.focus();
      } else if (next === "board" && !cursorIdRef.current) {
        const first = boardCursorOrderRef.current[0];
        if (first) setCursorId(first);
      } else if (next === "timeline" && !timelineCursorIdRef.current) {
        const first = timelineRef.current[0]?.id;
        if (first) setTimelineCursorId(first);
      } else if (next === "daily-task" && !dailyTaskCursorIdRef.current) {
        const first = dailyTasksRef.current[0]?.id;
        if (first) setDailyTaskCursorId(first);
      } else if (next === "comments" && !commentCursorIdRef.current) {
        // Seed the newest comment (bottom of the list, nearest the composer).
        const cs = commentsRef.current;
        const last = cs[cs.length - 1]?.id;
        if (last) setCommentCursorId(last);
      } else if (next === "main") {
        // `main` has no synthetic cursor — Tab into it lands directly on its first
        // (Tab) / last (Shift+Tab) own control so intra-pane traversal flows from
        // there. No control → just the underline (the editor was blurred above).
        const tabbables = mainPaneTabbables();
        const target = tabbables[dir === 1 ? 0 : tabbables.length - 1];
        if (target) target.focus();
      }
      return true;
    },
    [
      regionVisible,
      caretInListItem,
      mainPaneTabbables,
      enterPane,
      focusComposer,
      dailyTasksRef,
      setCursorId,
    ],
  );

  // Move keyboard focus to the pane above / below the current one in the vertical
  // center column (Main ↔ Sub ↔ Composer) — `dir` +1 down / -1 up. The DailyTask
  // pane is to the SIDE and the Kanban grid is 2-D, so neither joins this crossing.
  const crossPane = useCallback(
    (dir: 1 | -1): boolean => {
      // The pure core picks the adjacent visible pane in the column the cursor is
      // in (center OR right); null = clamp at the top / bottom, or the current pane
      // isn't in a crossing column.
      const visible = crossColumn(
        overlayRouteRef.current,
        regionRef.current,
      ).filter(regionVisible);
      const next = pickCrossPane(visible, regionRef.current, dir);
      if (!next) return false;
      // Release any focused editor so single keys reach the entered pane's cursor.
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      )
        active.blur();
      enterPane(next);
      setCursorVisible(true); // arrow-crossing seeds + shows the entered ring
      if (next === "composer") focusComposer();
      else if (next === "comment-composer")
        // Crossing down into the right-column comment composer focuses its editor
        // (it carries its own `data-pane`, so `focusComposer`'s center path skips it).
        document
          .querySelector<HTMLElement>(
            '[data-pane="comment-composer"] [contenteditable="true"]',
          )
          ?.focus();
      else seedRegionCursor(next, dir === 1 ? "first" : "last");
      return true;
    },
    [regionVisible, enterPane, focusComposer, seedRegionCursor],
  );

  // The composer's "↑ at the first line" exit: cross up out of the composer into
  // the Sub pane (timeline / comments) — landing on its bottom stop — or the Main
  // pane when the Sub pane is empty.
  const composerArrowUp = useCallback(() => {
    crossPane(-1);
  }, [crossPane]);

  // Focus entering any composer (by mouse or keyboard) makes the composer the
  // active region so the cursor pane it left drops its highlight.
  const composerFocused = useCallback(() => {
    enterPane("composer");
  }, [enterPane]);

  // The right-column comment composer is its own Tab stop / region (not the center
  // "composer"): focusing it settles there so the Comments pane stays highlighted
  // (and the center composer's ring, if any, clears).
  const commentComposerFocused = useCallback(() => {
    enterPane("comment-composer");
  }, [enterPane]);

  // ↑ at the comment composer's first line crosses up out of it — into the Comments
  // list (landing on its newest/bottom stop), or Daily tasks when the thread is
  // empty. The comment-side mirror of `composerArrowUp`; both reuse `crossPane`.
  const commentComposerArrowUp = useCallback(() => {
    crossPane(-1);
  }, [crossPane]);

  // Layer-1 dispatcher (modifier-based). The registry maps keys to action ids;
  // this maps ids to handlers. Board actions first land on the Todo board so the
  // key has a visible result.
  const runShortcut = useCallback(
    (id: string) => {
      switch (id) {
        case ShortcutId.ModeTodo:
          selectMode("todo");
          break;
        case ShortcutId.ModeNotes:
          selectMode("notes");
          break;
        case ShortcutId.ModeWiki:
          selectMode("wiki");
          break;
        case ShortcutId.ModeTags:
          selectMode("tags");
          break;
        case ShortcutId.HorizonAll:
          selectMode("todo");
          changeView("horizon");
          break;
        case ShortcutId.HorizonPrev:
          cycleHorizon(-1);
          break;
        case ShortcutId.HorizonNext:
          cycleHorizon(1);
          break;
        case ShortcutId.HistoryBack:
          goBack();
          break;
        case ShortcutId.HistoryForward:
          goForward();
          break;
        case ShortcutId.HorizonToday:
          selectMode("todo");
          selectHorizon("today");
          break;
        case ShortcutId.HorizonWeek:
          selectMode("todo");
          selectHorizon("week");
          break;
        case ShortcutId.HorizonSomeday:
          selectMode("todo");
          selectHorizon("someday");
          break;
        case ShortcutId.ViewToggle: {
          selectMode("todo");
          // From the all-horizons board, flip relative to the last list/kanban
          // choice; otherwise just swap list ↔ kanban.
          const v = viewRef.current;
          const base = v === "horizon" ? lastBoardView.current : v;
          changeView(base === "kanban" ? "list" : "kanban");
          break;
        }
        case ShortcutId.BoardToggle:
          // Already on the Todo board → toggle it; elsewhere → come back to it.
          if (railModeRef.current === "todo") {
            setBoardCollapsed((c) => !c);
          } else {
            selectMode("todo");
            setBoardCollapsed(false);
          }
          break;
        case ShortcutId.FocusModeToggle:
          toggleBottom();
          break;
        case ShortcutId.DailyTasksToggle:
          toggleDailyTasks();
          break;
        case ShortcutId.ComposerFocus:
          focusComposer();
          break;
        case ShortcutId.ItemNew:
          selectMode("todo");
          changeView("list"); // quick-add opens an inline editor in the list
          void quickAdd();
          break;
        case ShortcutId.DailyTaskNew:
          newDailyTask();
          break;
        case ShortcutId.WikiNew:
          newWikiPage();
          break;
        case ShortcutId.ArchivedToggle:
          // Radio select, matching the button: pick Archived (no un-toggle).
          // Leave it with a horizon shortcut / ⌘[ ⌘] (which clear `archived`).
          selectMode("todo");
          setArchived(true);
          break;
        case ShortcutId.StarToggle:
          selectMode("todo");
          setFilters((f) => ({ ...f, starredOnly: !f.starredOnly }));
          break;
        case ShortcutId.HideDoneToggle:
          selectMode("todo");
          setFilters((f) => ({ ...f, hideDone: !f.hideDone }));
          break;
        case ShortcutId.SettingsOpen:
          openSettings();
          break;
        case ShortcutId.CommandPalette:
          togglePalette();
          break;
        case ShortcutId.EndOfDay:
          confirm({
            title: "End of day?",
            body: "Export the activity log, clear it, and archive done items.",
            confirmLabel: "End day",
          }).then((ok) => {
            if (ok) endOfDay();
          });
          break;
        case ShortcutId.HelpToggle:
          setShowHelp((s) => !s);
          break;
      }
    },
    [
      selectMode,
      changeView,
      cycleHorizon,
      selectHorizon,
      toggleBottom,
      toggleDailyTasks,
      focusComposer,
      quickAdd,
      newDailyTask,
      newWikiPage,
      openSettings,
      togglePalette,
      endOfDay,
      goBack,
      goForward,
      setBoardCollapsed,
      setArchived,
      setFilters,
      setShowHelp,
      lastBoardView,
      confirm,
    ],
  );

  // Escape → close the help overlay, else step back out of a detail/wiki/dailyTask/
  // tag route (history back), then "blur" the focused pane: hide its underline +
  // cursor ring while RETAINING which pane / cursor was focused. Settings owns its
  // own Escape close (SettingsScreen). Returns true when consumed.
  const handleBack = useCallback((): boolean => {
    const action = decideBack({
      showHelp,
      hasOverlayRoute: !!(detailId || wikiName || dailyTaskId || tagName),
      paneFocusHidden,
    });
    switch (action.type) {
      case "closeHelp":
        setShowHelp(false);
        return true;
      case "backToBoard":
        backToBoard();
        return true;
      case "blurPane": {
        // Nothing open: blur the focused pane (dim the cue, keep the position).
        // Also release any focused native control so its ring / caret disappears.
        setPaneFocusHidden(true);
        const a = document.activeElement as HTMLElement | null;
        if (
          a &&
          (a.isContentEditable ||
            a.tagName === "INPUT" ||
            a.tagName === "TEXTAREA")
        )
          a.blur();
        return true;
      }
      case "passthrough":
        return false; // already blurred → let Escape pass through
    }
  }, [
    showHelp,
    detailId,
    wikiName,
    dailyTaskId,
    tagName,
    backToBoard,
    paneFocusHidden,
    setShowHelp,
  ]);

  // Layer-2 dispatcher (Phases A–C): unmodified single-key commands acting on the
  // active region's cursor. Builds a plain snapshot from the live refs + the
  // visibility helpers, lets the pure dispatcher decide the action, then executes
  // it (App stays the only mutation owner — this only calls the passed-in mutators).
  const handleItemKey = useCallback(
    (e: KeyboardEvent): boolean => {
      const snapshot: KeySnapshot = {
        region: regionRef.current,
        settingsOpen: settingsOpenRef.current,
        showHelp: showHelpRef.current,
        paneFocusHidden: paneFocusHiddenRef.current,
        cursorVisible: cursorVisibleRef.current,
        boardVisible: boardVisible(),
        timelineVisible: timelineVisible(),
        dailyTaskVisible: dailyTasksRegionVisible(),
        commentsVisible: commentsVisible(),
        mainOverlayVisible: mainOverlayVisible(),
        boardCursorId: cursorIdRef.current,
        timelineCursorId: timelineCursorIdRef.current,
        dailyTaskCursorId: dailyTaskCursorIdRef.current,
        commentCursorId: commentCursorIdRef.current,
        view: viewRef.current,
        boardOrder: boardOrderRef.current,
        kanbanGrid: kanbanGridIdsRef.current,
        kanbanRowMemo: kanbanRowMemoRef.current,
        timeline: timelineRef.current,
        dailyTaskIds: dailyTasksRef.current.map((m) => m.id),
        comments: commentsRef.current,
        commentsReadOnly: commentsReadOnlyRef.current,
      };
      const { reveal, action } = decideItemKeyAction(snapshot, {
        key: e.key,
        shiftKey: e.shiftKey,
      });

      // First arrow after a mouse click (ring off) or after Esc (pane blurred):
      // restore the pane highlight AND arm the ring.
      if (reveal) {
        setPaneFocusHidden(false);
        setCursorVisible(true);
      }

      // Execute the decided action through the passed-in handlers + the DOM side
      // effects the pure function can't perform (confirm dialogs, title lookups).
      switch (action.type) {
        case "none":
        case "consume":
          break;
        case "toggleHelp":
          setShowHelp((s) => !s);
          break;
        case "crossPane":
          crossPane(action.dir);
          break;
        case "setBoardCursor":
          setCursorId(action.id);
          break;
        case "moveKanbanCursor":
          kanbanRowMemoRef.current = action.row;
          if (action.id) setCursorId(action.id);
          break;
        case "setTimelineCursor":
          setTimelineCursorId(action.id);
          break;
        case "setDailyTaskCursor":
          setDailyTaskCursorId(action.id);
          break;
        case "setCommentCursor":
          setCommentCursorId(action.id);
          break;
        case "editLog":
          setEditingLogId(action.id);
          break;
        case "openNoteReply":
          setReplyingLogId(action.id);
          break;
        case "removeNote":
        case "removeNoteReply":
        case "removeSystemLog":
          // Arm the cursor line's inline delete (Delete → Enter confirms / Esc
          // cancels). The inline control owns the removal, shared with the mouse
          // path; the timeline lines key on `data-log-cursor-id`.
          armInlineDelete("data-log-cursor-id", action.id);
          break;
        case "openDailyTask":
          openDailyTask(action.id);
          break;
        case "toggleDailyTaskDone":
          toggleDailyTaskDone(action.id);
          break;
        case "toggleDailyTaskStar":
          toggleDailyTaskStar(action.id);
          break;
        case "deleteDailyTask": {
          const m = dailyTasksRef.current.find((x) => x.id === action.id);
          if (m)
            confirm({ title: `Delete "${m.title}"?`, tone: "danger" }).then(
              (ok) => ok && deleteDailyTask(action.id),
            );
          break;
        }
        case "editComment":
          setCommentEditingId(action.id);
          break;
        case "openCommentReply":
          setCommentReplyingId(action.id);
          break;
        case "removeComment":
        case "removeCommentReply":
        case "removeSystemComment":
          // Same inline-delete arming as the timeline (Delete → Enter / Esc), but
          // a Comments pane keys its lines on `data-comment-cursor-id`.
          armInlineDelete("data-comment-cursor-id", action.id);
          break;
        case "changeStatus":
          changeStatus(action.id, action.status);
          break;
        case "moveCard":
          moveCard(action.id, action.status, action.before, action.after);
          break;
        case "toggleDone":
          toggleDone(action.id);
          break;
        case "toggleStar":
          toggleStar(action.id);
          break;
        case "openDetail":
          openDetail(action.id);
          break;
        case "deleteItem": {
          const it = itemsRef.current.find((x) => x.id === action.id);
          if (it)
            confirm({ title: `Delete "${it.title}"?`, tone: "danger" }).then(
              (ok) => ok && deleteItem(action.id),
            );
          break;
        }
        case "openMenu":
          openCursorMenu(action.kind);
          break;
        case "editItem":
          setEditingItemId(action.id);
          break;
        case "toggleExpand":
          toggleExpand(action.id);
          break;
      }
      // Anything but `none` consumed the key, so the hook should preventDefault.
      return action.type !== "none";
    },
    [
      toggleExpand,
      toggleDone,
      toggleStar,
      openDetail,
      deleteItem,
      openCursorMenu,
      changeStatus,
      moveCard,
      openDailyTask,
      toggleDailyTaskDone,
      toggleDailyTaskStar,
      deleteDailyTask,
      boardVisible,
      timelineVisible,
      dailyTasksRegionVisible,
      mainOverlayVisible,
      commentsVisible,
      crossPane,
      setEditingItemId,
      setShowHelp,
      setCursorId,
      itemsRef,
      dailyTasksRef,
      confirm,
    ],
  );

  useKeybindings({
    onAction: runShortcut,
    onBack: handleBack,
    onItemKey: handleItemKey,
    onPaneSwitch: cyclePane,
  });

  // Map a `data-pane` logical name to the keyboard region it owns, route-aware:
  // the Main pane is `board` on the Todo route but `main` on an overlay route. The
  // center Sub pane (`data-pane="sub"`) is always the `timeline` now; the
  // right-column Comments pane carries its own `data-pane="comments"`. The board's
  // own rows route through `cursorToBoard`, so `data-pane="main"` is only consulted
  // on overlay routes.
  const paneToRegion = useCallback((pane: string | null): Region | null => {
    switch (pane) {
      case "main":
        return overlayRouteRef.current ? "main" : "board";
      case "sub":
        return "timeline";
      case "comments":
        return "comments";
      case "comment-composer":
        return "comment-composer";
      case "composer":
        return "composer";
      case "daily-task":
        return "daily-task";
      default:
        return null;
    }
  }, []);

  // Focusing any native control inside a pane (Tab into it, or click), or just
  // clicking anywhere in a pane, makes that pane the active region. One
  // window-level `focusin` + one capture `mousedown` map the event target up to
  // its nearest `[data-pane]` container.
  useEffect(() => {
    const toPane = (target: EventTarget | null): string | null => {
      const el = target as HTMLElement | null;
      return el?.closest?.("[data-pane]")?.getAttribute("data-pane") ?? null;
    };
    const onFocusIn = (e: FocusEvent) => {
      const r = paneToRegion(toPane(e.target));
      if (r) {
        enterPane(r);
        setCursorVisible(false); // focus the pane; arm the ring only on ↑/↓
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const r = paneToRegion(toPane(e.target));
      if (r) {
        enterPane(r);
        setCursorVisible(false);
      }
    };
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("mousedown", onMouseDown, true);
    };
  }, [paneToRegion, enterPane]);

  // Keep each cursor valid as its list changes (board: toggle done / filter /
  // delete / list↔kanban; timeline / dailyTask: add / remove). See useCursorResolve.
  useCursorResolve(boardCursorOrder, prevBoardOrderRef, setCursorId);
  useCursorResolve(timelineOrder, prevTimelineOrderRef, setTimelineCursorId);
  useCursorResolve(dailyTaskOrder, prevDailyTaskOrderRef, setDailyTaskCursorId);

  // Scroll the cursored board entry into view after an arrow move (no-op when
  // already visible). Covers List rows + Kanban cards.
  useEffect(() => {
    if (cursorId == null) return;
    document
      .querySelector(
        `[data-cursor-id="${cursorId}"],[data-card-cursor-id="${cursorId}"]`,
      )
      ?.scrollIntoView({ block: "nearest" });
  }, [cursorId]);
  useEffect(() => {
    if (timelineCursorId == null) return;
    document
      .querySelector(`[data-log-cursor-id="${timelineCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [timelineCursorId]);
  useEffect(() => {
    if (dailyTaskCursorId == null) return;
    document
      .querySelector(`[data-daily-task-cursor-id="${dailyTaskCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [dailyTaskCursorId]);

  // Settle the active region on a route change: every overlay page lands on its
  // Main pane — the page body, which auto-focuses its editor (the Comments pane is
  // now a side region reached by Tab / click, no longer the landing surface).
  // Leaving every overlay restores the board. The cursor starts unset so the ring
  // appears only once an arrow lands. Un-blur too.
  useEffect(() => {
    if (detailId || dailyTaskId || wikiName || tagName) setRegion("main");
    else setRegion((r) => (r === "comments" || r === "main" ? "board" : r));
    setCommentCursorId(null);
    setCommentEditingId(null);
    setCommentReplyingId(null);
    setPaneFocusHidden(false);
  }, [detailId, dailyTaskId, wikiName, tagName]);

  // Keep the comment cursor valid as the active list changes (add / remove).
  useCursorResolve(commentOrder, prevCommentOrderRef, setCommentCursorId);

  // Scroll the cursored comment into view after an arrow move.
  useEffect(() => {
    if (commentCursorId == null) return;
    document
      .querySelector(`[data-comment-cursor-id="${commentCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [commentCursorId]);

  return {
    region,
    activeRegion,
    cursorRegion,
    timelineCursorId,
    dailyTaskCursorId,
    commentCursorId,
    commentEditingId,
    setCommentEditingId,
    commentReplyingId,
    setCommentReplyingId,
    editingLogId,
    setEditingLogId,
    replyingLogId,
    setReplyingLogId,
    menuSignal,
    cursorToBoard,
    cursorToTimeline,
    cursorToComment,
    composerArrowUp,
    composerFocused,
    commentComposerArrowUp,
    commentComposerFocused,
    runShortcut,
  };
}
