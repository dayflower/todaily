import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import type { BoardNode, Filters } from "../domain/selectors";
import type {
  Horizon,
  MainMode,
  Status,
  TodoItem,
  View,
} from "../domain/types";

interface BoardLensParams {
  /** Leave any overlay route / Settings and land on a main mode (App's `selectMode`). */
  selectMode: (m: MainMode) => void;
}

export interface BoardLens {
  view: View;
  horizon: Horizon;
  /** Whether the all-horizons board also shows subtasks (SPEC#sub-todos). */
  showHorizonSubtasks: boolean;
  toggleHorizonSubtasks: () => void;
  /** All-horizons board status filter, or null for all statuses. */
  horizonStatusFilter: Status | null;
  setHorizonStatusFilter: Dispatch<SetStateAction<Status | null>>;
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  /** Whether the read-only Archived lens is selected. */
  archived: boolean;
  setArchived: Dispatch<SetStateAction<boolean>>;
  /** Whether the Cold lens is selected (derived — `horizon === "cold"`). */
  coldView: boolean;
  /** Expanded List rows (a global Set, not per-horizon). */
  expanded: Set<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  /** The last list/kanban view, for leaving the all-horizons board. */
  lastBoardView: RefObject<View>;
  changeView: (v: View) => void;
  selectHorizon: (h: Horizon) => void;
  cycleHorizon: (dir: 1 | -1) => void;
  openHorizon: (h: Horizon) => void;
}

// The raw board view state — which lens is up (list / kanban / horizon /
// Archived / Cold), the selected horizon, the board filters, and the expanded
// List rows — plus the selection actions over it. Extracted from App as one
// unit because the pieces form a single selection group: picking a view leaves
// Archived, picking a horizon leaves the all-horizons board, etc. Runs BEFORE
// `useBoardDerivations` (which projects this state over the items).
export function useBoardLens({ selectMode }: BoardLensParams): BoardLens {
  const [view, setView] = useState<View>("list");
  const [horizon, setHorizon] = useState<Horizon>("today");
  // Whether the all-horizons board also shows subtasks (each in its own horizon
  // column, with a breadcrumb back to its project). Off by default — the board
  // stays a top-level planning overview unless the user opts in (SPEC#sub-todos).
  const [showHorizonSubtasks, setShowHorizonSubtasks] = useState(false);
  const toggleHorizonSubtasks = useCallback(
    () => setShowHorizonSubtasks((s) => !s),
    [],
  );
  // All-horizons board status filter — show one status across every horizon
  // (e.g. "everything I'm Waiting on"), or all statuses when null. Status is an
  // axis orthogonal to horizon (SPEC#status-and-horizon), so this slices the
  // board rather than selecting a horizon; ignored by the List / Kanban lenses.
  const [horizonStatusFilter, setHorizonStatusFilter] = useState<Status | null>(
    null,
  );
  const [filters, setFilters] = useState<Filters>({
    starredOnly: false,
    hideDone: false,
  });
  // The read-only Archived view is a separate lens, orthogonal to list/kanban.
  // Archived items live in the Markdown file tree, not in `items`;
  // the index rows + an archived item's on-demand DetailPage
  // are loaded by `useLazyRouteData`.
  const [archived, setArchived] = useState(false);
  // Whether the Cold lens is selected (an active horizon reached by its own icon,
  // SPEC#layout). Like Archived it is a full-screen, restore-only view, not a tab
  // — so it gates the board body, the board-maximized layout, the keyboard board
  // cursor, and the icon's pressed state. Derived (not its own state): selecting
  // Cold just sets `horizon` to "cold" via selectHorizon.
  const coldView = !archived && view !== "horizon" && horizon === "cold";
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Remember the last list/kanban view so leaving the all-horizons board
  // returns to whichever board the user was last on.
  const lastBoardView = useRef<View>("list");
  const changeView = useCallback((v: View) => {
    if (v !== "horizon") lastBoardView.current = v;
    setView(v);
    setArchived(false); // picking a view leaves the Archived selection
  }, []);

  // Picking a horizon also drops out of the all-horizons board back to the
  // last list/kanban view, so the tabs double as an exit from horizon mode.
  // It also leaves Archived — horizons and Archived are one selection group.
  const selectHorizon = useCallback((h: Horizon) => {
    setHorizon(h);
    setView((v) => (v === "horizon" ? lastBoardView.current : v));
    setArchived(false);
  }, []);

  // ⌘[ / ⌘] step through the board's four planning views in order: the three
  // horizons plus the all-horizons board as the last position (⌘0 jumps there
  // directly). Wraps around. The current position is the horizon, or the
  // all-board when the horizon view is up.
  const cycleHorizon = useCallback(
    (dir: 1 | -1) => {
      const horizons: Horizon[] = ["today", "week", "someday"];
      // 0..2 → horizons, 3 → all-horizons board.
      const at =
        view === "horizon" ? 3 : Math.max(0, horizons.indexOf(horizon));
      const next = (at + dir + 4) % 4;
      selectMode("todo");
      if (next === 3) changeView("horizon");
      else selectHorizon(horizons[next]);
    },
    [selectMode, selectHorizon, changeView, view, horizon],
  );

  // The detail breadcrumb's root crumb jumps to the board list the item lives
  // on: leave the detail overlay (selectMode → "#/"), then select its horizon —
  // or the Archived view for a terminal-archived item.
  const openHorizon = useCallback(
    (h: Horizon) => {
      selectMode("todo");
      if (h === "archived") setArchived(true);
      else selectHorizon(h);
    },
    [selectMode, selectHorizon],
  );

  return {
    view,
    horizon,
    showHorizonSubtasks,
    toggleHorizonSubtasks,
    horizonStatusFilter,
    setHorizonStatusFilter,
    filters,
    setFilters,
    archived,
    setArchived,
    coldView,
    expanded,
    setExpanded,
    lastBoardView,
    changeView,
    selectHorizon,
    cycleHorizon,
    openHorizon,
  };
}

interface BoardListActionsParams {
  /** The full item set (for the Cold view's newest-first slice). */
  items: TodoItem[];
  /** The current List tab's rows (from `useBoardDerivations`). */
  boardNodes: BoardNode[];
  expanded: Set<string>;
  setExpanded: Dispatch<SetStateAction<Set<string>>>;
  /** Reorder mutators from the data hook (take the visible top-level id order). */
  sortDoneToBottom: (visibleIds: string[]) => void;
  sortStarredToTop: (visibleIds: string[]) => void;
}

export interface BoardListActions {
  toggleExpand: (id: string) => void;
  /** True when every expandable visible row is already open. */
  allExpanded: boolean;
  /** Bulk expand/collapse over the visible rows, or undefined when none expand. */
  toggleExpandAll: (() => void) | undefined;
  /** Sink done/dropped rows, or undefined when no finished row is visible. */
  onSortDoneToBottom: (() => void) | undefined;
  /** Raise starred rows, or undefined when no starred row is visible. */
  onSortStarredToTop: (() => void) | undefined;
  /** Cold-horizon items, newest-updated first, for the Cold view. */
  coldItems: TodoItem[];
}

// The expand / sort actions over the visible board rows — derived from
// `boardNodes`, so this runs AFTER `useBoardDerivations` (the lens state above
// feeds it; the two stages can't merge). The sort/expand-all callbacks are
// undefined when they'd have nothing to act on, matching the BoardPane props
// that hide the buttons.
export function useBoardListActions({
  items,
  boardNodes,
  expanded,
  setExpanded,
  sortDoneToBottom,
  sortStarredToTop,
}: BoardListActionsParams): BoardListActions {
  const toggleExpand = useCallback(
    (id: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [setExpanded],
  );

  // Ids of the currently-visible top-level rows that have something to expand
  // (children or a detail body) — the targets of the bulk expand/collapse
  // toggle. Mirrors ListView's `expandable` predicate; detached cross-horizon
  // child rows (`node.parent`) aren't expandable there, so they're excluded.
  const expandableIds = useMemo(
    () =>
      boardNodes
        .filter(
          (n) =>
            n.parent === null &&
            (n.children.length > 0 || !!n.item.description),
        )
        .map((n) => n.item.id),
    [boardNodes],
  );
  // True when every expandable row in the current view is already open — drives
  // the toggle's icon/label and whether a click expands or collapses.
  const allExpanded =
    expandableIds.length > 0 && expandableIds.every((id) => expanded.has(id));
  // Bulk toggle: collapse all visible rows when they're all open, otherwise
  // expand them all. Operates only on the visible `expandableIds` so rows
  // expanded on other horizons keep their state (the Set is global, not
  // per-horizon). Only meaningful when there's at least one expandable row.
  const doToggleExpandAll = useCallback(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const allOpen =
        expandableIds.length > 0 && expandableIds.every((id) => next.has(id));
      for (const id of expandableIds) {
        if (allOpen) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, [expandableIds, setExpanded]);
  const toggleExpandAll =
    expandableIds.length > 0 ? doToggleExpandAll : undefined;

  // The current List tab's top-level rows, in display order — the targets of the
  // "sink done to bottom" action. Detached cross-horizon child rows (`node.parent`)
  // aren't reorderable, so they're excluded (matching ListView's sortable set).
  const visibleTopIds = useMemo(
    () => boardNodes.filter((n) => n.parent === null).map((n) => n.item.id),
    [boardNodes],
  );
  // Offer the sink action whenever any finished (done/dropped) row is visible,
  // mirroring the starred sort — the button stays put instead of flickering as
  // rows change status, and clicking when already in band order is a harmless
  // no-op. Visible top-level rows only.
  const canSortDone = useMemo(
    () =>
      boardNodes.some(
        (n) =>
          n.parent === null &&
          (n.item.status === "done" || n.item.status === "dropped"),
      ),
    [boardNodes],
  );
  const doSortDoneToBottom = useCallback(
    () => sortDoneToBottom(visibleTopIds),
    [sortDoneToBottom, visibleTopIds],
  );
  // Offer the "raise starred to top" action whenever any starred row is visible
  // — unlike the done sort it doesn't require an out-of-band row, so the button
  // stays put instead of flickering as rows are re-pinned (clicking when already
  // sorted is a harmless no-op). Visible top-level rows only.
  const canSortStarred = useMemo(
    () => boardNodes.some((n) => n.parent === null && n.item.starred),
    [boardNodes],
  );
  const doSortStarredToTop = useCallback(
    () => sortStarredToTop(visibleTopIds),
    [sortStarredToTop, visibleTopIds],
  );

  // Cold items for the Cold view: live `items` on the cold horizon, newest-
  // updated first. (Comparing ISO strings sorts chronologically.)
  const coldItems = useMemo(
    () =>
      items
        .filter((it) => it.horizon === "cold")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [items],
  );

  return {
    toggleExpand,
    allExpanded,
    toggleExpandAll,
    onSortDoneToBottom: canSortDone ? doSortDoneToBottom : undefined,
    onSortStarredToTop: canSortStarred ? doSortStarredToTop : undefined,
    coldItems,
  };
}
