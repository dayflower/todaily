import { useMemo } from "react";
import type { BoardSummary } from "../components/BoardPane";
import {
  flattenCommentOrder,
  flattenListOrder,
  flattenTimelineOrder,
} from "../domain/navigation";
import {
  applyFilters,
  type BoardNode,
  boardTree,
  byHorizon,
  childMap,
  childStats,
  type Filters,
  type HorizonOccupancy,
  horizonOccupancy,
  kanbanColumns,
  terminalItemIds,
} from "../domain/selectors";
import {
  type DailyTask,
  type EntryLog,
  HORIZON_LABEL,
  type Horizon,
  type LogEntry,
  STATUS_LABEL,
  type Status,
  type TodoItem,
  type View,
  type WikiPage as WikiPageModel,
} from "../domain/types";

export type { BoardSummary };

// A stable empty `logs` reference for routes with no active entity, so the
// `activeComments` memo below doesn't recompute on every render.
const EMPTY_LOGS: EntryLog[] = [];

interface Params {
  items: TodoItem[];
  filters: Filters;
  horizon: Horizon;
  view: View;
  showHorizonSubtasks: boolean;
  /** All-horizons board only: show one status across every tabbed horizon, or
   * all statuses when null. Ignored by List / Kanban (which scope to a horizon). */
  horizonStatusFilter: Status | null;
  expanded: Set<string>;
  timeline: LogEntry[];
  showSystemMessages: boolean;
  /** Same preference for the Comments pane — filters the comment cursor order. */
  showSystemMessagesInComments: boolean;
  dailyTasks: DailyTask[];
  archived: boolean;
  archivedRefCount: number;
  detailId: string | null;
  dailyTaskId: string | null;
  wikiName: string | null;
  archivedDetail: TodoItem | null;
  wikiPage: WikiPageModel | null;
}

export interface BoardDerivations {
  /** The current board's item set (horizon-scoped, or all active for the Horizon board). */
  boardItems: TodoItem[];
  /** List-view rows: top-level items + detached cross-horizon subtask rows. */
  boardNodes: BoardNode[];
  /** The List board's visual row order (the keyboard cursor's List walk). */
  boardOrder: string[];
  /** The Kanban 2-D grid: one id list per status column, in STATUS_ORDER. */
  kanbanGridIds: string[][];
  /** The board cursor's validity order (List flatten, or Kanban grid flattened). */
  boardCursorOrder: string[];
  /** The timeline as rendered/navigated (user notes only when system msgs off). */
  visibleTimeline: LogEntry[];
  /** Flattened timeline order (each note + its replies) for the keyboard cursor. */
  timelineOrder: string[];
  /** DailyTask id order for the dailyTask cursor. */
  dailyTaskOrder: string[];
  /** Active overlay route's comment id order for the comment cursor. */
  commentOrder: string[];
  /** Sub-todo counts per parent (badge). */
  subStats: ReturnType<typeof childStats>;
  /** Children per parent (hover popover). */
  subItems: ReturnType<typeof childMap>;
  /** Per-horizon occupancy for the selector-button dots. */
  horizonStatus: Record<Horizon, HorizonOccupancy>;
  /** childId → parent item, for the Kanban child-card breadcrumb. */
  parentById: Map<string, TodoItem>;
  /** One-line board summary for the collapse handle. */
  boardSummary: BoardSummary;
  /** The active detail item (active or on-demand archived), or null. */
  detailItem: TodoItem | null;
  /** The active dailyTask for the dailyTask route, or null. */
  dailyTask: DailyTask | null;
  /** The active overlay route's log (item / dailyTask / wiki) — comments and
   *  system milestones interleaved; both are keyboard cursor stops. */
  activeComments: EntryLog[];
  /** The detail item's parent (for the subtask breadcrumb), or null. */
  detailParent: TodoItem | null;
}

// Pure, render-derived projections over the data + UI state — the board's item
// set / row orders / Kanban grid, the cursor-validity orders, the sub-todo maps,
// the per-horizon occupancy, the board summary, and the active route's item /
// dailyTask / comment list. No state, no effects: extracting this keeps the heavy
// `useMemo` math out of App. The keyboard hook (and App's ref mirrors / cursor
// effects) consume these returned values.
export function useBoardDerivations({
  items,
  filters,
  horizon,
  view,
  showHorizonSubtasks,
  horizonStatusFilter,
  expanded,
  timeline,
  showSystemMessages,
  showSystemMessagesInComments,
  dailyTasks,
  archived,
  archivedRefCount,
  detailId,
  dailyTaskId,
  wikiName,
  archivedDetail,
  wikiPage,
}: Params): BoardDerivations {
  // Terminal-item ids (done OR dropped) over the full set, so the "hide done"
  // filter can also drop the children of a terminal parent even in a
  // horizon-scoped subset (SPEC#sub-todos).
  const terminalIds = useMemo(() => terminalItemIds(items), [items]);

  // The horizon board spans all horizons (that's the point — it's where you
  // move items between them) and shows only top-level rows. List / Kanban stay
  // scoped to the horizon picked in the toolbar.
  const boardItems = useMemo(
    () =>
      view === "horizon"
        ? applyFilters(
            // The all-horizons board spans the tabbed horizons only — archived
            // items (their own read-only view) and cold items (their own
            // icon-reached view, SPEC#layout) never appear on a board. Subtasks
            // are top-level-equivalent rows here only when the user opts in. An
            // optional status filter narrows the board to one status across all
            // horizons (e.g. "everything I'm Waiting on", SPEC#status-and-horizon).
            items.filter(
              (it) =>
                it.horizon !== "archived" &&
                it.horizon !== "cold" &&
                (showHorizonSubtasks || !it.parentId) &&
                (horizonStatusFilter === null ||
                  it.status === horizonStatusFilter),
            ),
            filters,
            terminalIds,
          )
        : applyFilters(byHorizon(items, horizon), filters, terminalIds),
    [
      items,
      horizon,
      filters,
      view,
      showHorizonSubtasks,
      horizonStatusFilter,
      terminalIds,
    ],
  );

  // List view rows (SPEC#sub-todos): top-level items carrying ALL children, plus
  // detached rows for cross-horizon subtasks (a Today subtask of a Someday
  // project shows on the Today tab with a breadcrumb). `byHorizon` alone would
  // float those as bare orphans.
  const boardNodes = useMemo(
    () => boardTree(applyFilters(items, filters, terminalIds), horizon),
    [items, filters, horizon, terminalIds],
  );

  // The List board's visual row order — the sequence the
  // keyboard cursor walks, matching exactly how `ListView` paints rows (incl.
  // expanded children).
  const boardOrder = useMemo(
    () => flattenListOrder(boardNodes, expanded),
    [boardNodes, expanded],
  );

  // The Kanban 2-D grid: one id list per status column,
  // in `STATUS_ORDER`, over the current board's items — the structure the grid
  // cursor walks.
  const kanbanGridIds = useMemo(
    () => kanbanColumns(boardItems).map((c) => c.items.map((it) => it.id)),
    [boardItems],
  );

  // The board cursor's validity order: the List flatten, or the Kanban grid
  // flattened (column-major) — used to re-resolve the cursor when the board
  // changes and to seed it on Tab.
  const boardCursorOrder = useMemo(
    () => (view === "kanban" ? kanbanGridIds.flat() : boardOrder),
    [view, kanbanGridIds, boardOrder],
  );

  // The timeline as rendered / navigated: user notes only when system messages
  // are toggled off (the Activity-header toggle). Drives the panes AND the
  // keyboard-cursor order below, so hidden lines are unreachable.
  const visibleTimeline = useMemo(
    () =>
      showSystemMessages
        ? timeline
        : timeline.filter((en) => en.kind !== "system"),
    [timeline, showSystemMessages],
  );

  const timelineOrder = useMemo(
    () => flattenTimelineOrder(visibleTimeline),
    [visibleTimeline],
  );
  const dailyTaskOrder = useMemo(
    () => dailyTasks.map((m) => m.id),
    [dailyTasks],
  );

  // Sub-todo counts (badge) and the children themselves (hover popover), both
  // from the full item set so filters don't skew them.
  const subStats = useMemo(() => childStats(items), [items]);
  const subItems = useMemo(() => childMap(items), [items]);

  // Per-horizon occupancy for the selector-button dot (empty / all-done / has
  // open), so the user can see at a glance which horizons hold work.
  const horizonStatus = useMemo(() => horizonOccupancy(items), [items]);

  // childId → parent item, for the Kanban child-card breadcrumb (the parent may
  // live on another horizon, so it isn't in the column's own item set).
  const parentById = useMemo(() => {
    const byId = new Map(items.map((it) => [it.id, it]));
    const m = new Map<string, TodoItem>();
    for (const it of items) {
      if (!it.parentId) continue;
      const parent = byId.get(it.parentId);
      if (parent) m.set(it.id, parent);
    }
    return m;
  }, [items]);

  // One-line board summary shown on the collapse handle (SPEC#timeline), scoped to
  // the currently selected lens: `{Horizon} ({done}/{all})` for a horizon board,
  // a bare `Horizon` label (no count) for the all-horizons Horizon view, and
  // `Archived (N)` (no done count) when the Archived lens is active.
  const boardSummary = useMemo<BoardSummary>(() => {
    if (archived) {
      return {
        label: HORIZON_LABEL.archived,
        done: null,
        all: archivedRefCount,
      };
    }
    if (view === "horizon") {
      // Surface the active status filter on the collapsed handle, so a narrowed
      // all-horizons board (e.g. "Waiting") reads clearly when collapsed.
      const label = horizonStatusFilter
        ? `Horizon · ${STATUS_LABEL[horizonStatusFilter]}`
        : "Horizon";
      return { label, done: null, all: null };
    }
    const scoped = byHorizon(items, horizon);
    return {
      label: HORIZON_LABEL[horizon],
      done: scoped.filter((it) => it.status === "done").length,
      all: scoped.length,
    };
  }, [items, horizon, view, archived, archivedRefCount, horizonStatusFilter]);

  // The detail item is an active item (from `items`) or, for an archived route,
  // the on-demand `archivedDetail` fetched from the file tree (read-only).
  const detailItem =
    items.find((x) => x.id === detailId) ??
    (archivedDetail?.id === detailId ? archivedDetail : null);

  // The dailyTask for the active `#/daily-task/:id` route, from the day-scoped list.
  // `null` once it has left the list (end-of-day) — DailyTaskPage shows a notice.
  const dailyTask = dailyTasks.find((m) => m.id === dailyTaskId) ?? null;

  // The active overlay route's log (item detail / dailyTask / wiki) — comments
  // interleaved with read-only system milestones (SPEC#timeline).
  const activeLogs: EntryLog[] =
    detailId && detailItem
      ? detailItem.logs
      : dailyTaskId && dailyTask
        ? dailyTask.logs
        : wikiName && wikiPage
          ? wikiPage.logs
          : EMPTY_LOGS;

  // The entity log drives keyboard navigation: comments AND system milestones are
  // cursor stops (both are deletable, SPEC#timeline) — but only the ones the
  // Comments pane actually renders. With system messages hidden they drop out of
  // the cursor order too, so the cursor can't land on a hidden line (mirrors
  // `visibleTimeline`). Memoized so the order stays stable across unrelated renders.
  const activeComments = useMemo<EntryLog[]>(
    () =>
      showSystemMessagesInComments
        ? activeLogs
        : activeLogs.filter((e) => e.kind !== "system"),
    [activeLogs, showSystemMessagesInComments],
  );

  const commentOrder = useMemo(
    // Comments + their replies + system milestones, flattened so each is its own
    // cursor stop (mirrors timelineOrder). `activeComments` is recomputed each
    // render; keying on it keeps the order stable as long as the set is unchanged.
    () => flattenCommentOrder(activeComments),
    [activeComments],
  );

  const detailParent =
    detailItem?.parentId != null
      ? (items.find((x) => x.id === detailItem.parentId) ?? null)
      : null;

  return {
    boardItems,
    boardNodes,
    boardOrder,
    kanbanGridIds,
    boardCursorOrder,
    visibleTimeline,
    timelineOrder,
    dailyTaskOrder,
    commentOrder,
    subStats,
    subItems,
    horizonStatus,
    parentById,
    boardSummary,
    detailItem,
    dailyTask,
    activeComments,
    detailParent,
  };
}
