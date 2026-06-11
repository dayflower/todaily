import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  GalleryHorizontalEnd,
  ListTree,
  Plus,
} from "lucide-react";
import type { ReactNode, PointerEvent as ReactPointerEvent } from "react";
import type { Filters, HorizonOccupancy } from "../domain/selectors";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type View,
} from "../domain/types";
import { isMac } from "../lib/platform";
import { MeetingsToggle } from "./MeetingsToggle";
import { ResizeHandle } from "./ResizeHandle";
import { Tooltip } from "./Tooltip";

const VIEW_LABEL: Record<View, string> = {
  list: "List",
  kanban: "Kanban",
  horizon: "Horizon",
};

// One-line summary shown on the collapse handle (SPEC §5.10), scoped to the
// currently selected lens. `done` is null for the Archived lens (count only);
// `all` is null for the Horizon view (label only, no count).
export interface BoardSummary {
  label: string;
  done: number | null;
  all: number | null;
}

interface Props {
  horizon: Horizon;
  onHorizon: (h: Horizon) => void;
  /** Per-horizon occupancy for the selector-button dot. */
  horizonStatus: Record<Horizon, HorizonOccupancy>;
  view: View;
  onView: (v: View) => void;
  /** Whether the all-horizons board also lists subtasks (Horizon view only). */
  showHorizonSubtasks: boolean;
  onToggleHorizonSubtasks: () => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  /** Whether the read-only Archived view is active. */
  archived: boolean;
  onToggleArchived: () => void;
  /** Whether the overlay is collapsed to its handle (board hidden). */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Horizon-scoped summary for the collapse handle. */
  summary: BoardSummary;
  /**
   * Full-screen lens (Kanban / Horizon / Archived) — derived by App as
   * `view !== "list" || archived`. Maximized takes the whole column (the log
   * hides below); the List view instead shrinks to `min(content, 70vh)` and
   * lets the log show beneath it.
   */
  maximized: boolean;
  /**
   * Board body height (px) in the List view, set by the draggable boundary at
   * its bottom edge. Ignored when maximized (the lens fills the column).
   */
  boardHeight: number;
  /** Begins a board-height drag (from `useDragResize`). */
  onResizeStart: (e: ReactPointerEvent) => void;
  /** Meetings-pane visibility + toggle (hosted at the header's right edge off-mac). */
  meetingsVisible: boolean;
  onToggleMeetings: () => void;
  /** The board body (List / Kanban / Horizon / Archived) rendered by App. */
  children: ReactNode;
  /** FAB — shown only in list view; calls back to open the inline add row. */
  onQuickAdd?: () => void;
  /** Whether the inline add row is currently open (hides the FAB while active). */
  quickAdding?: boolean;
}

// The TODO board pane (SPEC §5.10): the top section of the main column, with
// the activity log stacked below it (in-flow, not floating — so its scroll
// container can't crop the board's menus). Collapsed, it shows only the
// one-line handle and the log fills the column; expanded, the board-specific
// controls (horizon nav + horizon board, list/kanban toggle, Archived toggle,
// Star filter) ride its header. A maximized lens (Kanban / Horizon / Archived)
// grows to fill the column (flex-1); the List view shrinks to its content. End
// of day is NOT here — it moved to the rail.
export function BoardPane({
  horizon,
  onHorizon,
  horizonStatus,
  view,
  onView,
  showHorizonSubtasks,
  onToggleHorizonSubtasks,
  filters,
  onFilters,
  archived,
  onToggleArchived,
  collapsed,
  onToggleCollapsed,
  summary,
  maximized,
  boardHeight,
  onResizeStart,
  meetingsVisible,
  onToggleMeetings,
  children,
  onQuickAdd,
  quickAdding,
}: Props) {
  return (
    <div
      className={[
        "relative flex flex-col border-slate-200 border-b bg-white",
        !collapsed && maximized ? "min-h-0 flex-1" : "shrink-0",
      ].join(" ")}
    >
      {/* Column header mirroring the right-pane "Meetings" label, so the left
          and right columns share a same-height, same-styled top heading. On
          macOS the label lives in the unified titlebar instead (see TitleBar),
          so this in-pane header is dropped there. */}
      {!isMac && (
        <div className="flex h-11 shrink-0 items-center border-slate-200 border-b px-6">
          <h2 className="font-semibold text-slate-400 text-xs uppercase tracking-wide">
            Todo
          </h2>
          <MeetingsToggle
            visible={meetingsVisible}
            onToggle={onToggleMeetings}
            className="ml-auto"
          />
        </div>
      )}

      {/* Fixed min-height so the collapse handle's chevron sits at the same
          vertical position whether the controls row is shown (expanded) or not
          (collapsed) — otherwise the handle jumps as the row height changes. */}
      <div className="flex min-h-12 flex-wrap items-center gap-3 px-6 py-2">
        {/* Collapse handle + horizon-scoped summary. */}
        <Tooltip label={collapsed ? "Show board" : "Hide board"}>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 text-sm hover:text-slate-900"
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            {collapsed && (
              <>
                <span>{summary.label}</span>
                {summary.all != null && (
                  <span className="text-slate-400">
                    (
                    {summary.done == null
                      ? summary.all
                      : `${summary.done}/${summary.all}`}
                    )
                  </span>
                )}
              </>
            )}
          </button>
        </Tooltip>

        {!collapsed && (
          <>
            {/* horizon selector — Today / Week / Someday and Archived form one
                mutually-exclusive selection (the Archived toggle lives in the
                right cluster). Picking a horizon here leaves Archived. */}
            <nav className="flex gap-1 text-sm">
              {HORIZON_ORDER.map((h) => {
                const occ = horizonStatus[h] ?? "empty";
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onHorizon(h)}
                    className={[
                      "flex items-center gap-1.5 rounded-lg px-3 py-1",
                      !archived && view !== "horizon" && horizon === h
                        ? "bg-primary-600 text-white"
                        : "text-slate-500 hover:bg-slate-100",
                    ].join(" ")}
                  >
                    {HORIZON_LABEL[h]}
                    {/* Occupancy indicator: an amber dot means open items, a
                        check means all done (clear completion cue, in
                        currentColor so it adapts to the active button's white
                        text rather than fighting the amber primary), nothing
                        means empty. Wrapped in a fixed-size box so button
                        widths stay steady across states. */}
                    <span
                      aria-hidden
                      className="grid size-3.5 place-items-center"
                    >
                      {occ === "open" ? (
                        <span className="size-1.5 rounded-full bg-amber-400" />
                      ) : occ === "done" ? (
                        <Check size={12} className="opacity-60" />
                      ) : null}
                    </span>
                  </button>
                );
              })}
              {/* All-horizons board — a view switch, not a horizon, so it's an
                  icon-only button (set apart from the Today/Week/Someday tabs
                  it sits beside). */}
              <Tooltip label={VIEW_LABEL.horizon}>
                <button
                  type="button"
                  onClick={() => onView("horizon")}
                  aria-label={VIEW_LABEL.horizon}
                  aria-pressed={!archived && view === "horizon"}
                  className={[
                    "grid size-8 place-items-center rounded-lg border",
                    !archived && view === "horizon"
                      ? "border-primary-600 bg-white text-primary-700"
                      : "border-transparent text-slate-500 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <GalleryHorizontalEnd size={16} />
                </button>
              </Tooltip>
            </nav>

            <span className="h-5 w-px bg-slate-200" />

            {/* list / kanban toggle — disabled on the all-horizons board, which
                has no single horizon to lay out as a list or kanban. */}
            <div
              className={[
                "flex rounded-lg bg-slate-100 p-0.5 text-sm",
                view === "horizon" || archived ? "opacity-50" : "",
              ].join(" ")}
            >
              {(["list", "kanban"] as View[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={view === "horizon" || archived}
                  onClick={() => onView(v)}
                  className={[
                    "rounded-md px-3 py-1",
                    !archived && view === v
                      ? "bg-white text-slate-800 shadow"
                      : "text-slate-500",
                    view === "horizon" || archived ? "cursor-not-allowed" : "",
                  ].join(" ")}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>

            {/* subtasks toggle — only meaningful on the all-horizons board,
                where it adds each subtask to its own horizon column (with a
                breadcrumb back to its project). Disabled otherwise. */}
            <Tooltip label="Show subtasks on the horizon board">
              <button
                type="button"
                disabled={view !== "horizon" || archived}
                onClick={onToggleHorizonSubtasks}
                aria-pressed={showHorizonSubtasks}
                className={[
                  "flex items-center gap-1 rounded-lg border px-3 py-1 text-sm",
                  view === "horizon" && !archived
                    ? showHorizonSubtasks
                      ? "border-primary-600 bg-white text-primary-700"
                      : "border-transparent text-slate-500 hover:bg-slate-100"
                    : "cursor-not-allowed border-transparent text-slate-400 opacity-50",
                ].join(" ")}
              >
                <ListTree size={14} />
                Subtasks
              </button>
            </Tooltip>

            <div className="ml-auto flex items-center gap-2">
              {/* Archived view — a selection peer of the horizon tabs (not a
                  filter), placed left of the star. Click again to return. */}
              <Tooltip label="Archived">
                <button
                  type="button"
                  onClick={onToggleArchived}
                  aria-pressed={archived}
                  className={[
                    "grid size-8 place-items-center rounded-lg",
                    archived
                      ? "bg-primary-600 text-white"
                      : "text-slate-400 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <Archive size={16} />
                </button>
              </Tooltip>
              <Tooltip
                label={
                  filters.starredOnly
                    ? "Showing starred only — click to show all"
                    : "Show starred only"
                }
              >
                <button
                  type="button"
                  onClick={() =>
                    onFilters({ ...filters, starredOnly: !filters.starredOnly })
                  }
                  aria-pressed={filters.starredOnly}
                  className={[
                    "rounded-lg px-2.5 py-1 text-sm",
                    filters.starredOnly
                      ? "bg-amber-100 text-amber-700"
                      : "text-slate-400 hover:bg-slate-100",
                  ].join(" ")}
                >
                  ★
                </button>
              </Tooltip>
            </div>
          </>
        )}
      </div>

      {/* Board body. A maximized lens fills the log scroll region above the
          composer; the List view takes an explicit, drag-resizable height (the
          board ↔ log boundary) and scrolls internally. */}
      {!collapsed && (
        <div
          className={
            maximized ? "min-h-0 flex-1 overflow-y-auto" : "overflow-y-auto"
          }
          style={maximized ? undefined : { height: boardHeight }}
        >
          {children}
        </div>
      )}

      {/* FAB — list view only, hidden while the inline add row is open so it
          doesn't overlap. Positioned absolute within this `relative` wrapper so
          it stays pinned to the corner regardless of scroll position. */}
      {!collapsed &&
        !archived &&
        view === "list" &&
        onQuickAdd &&
        !quickAdding && (
          <Tooltip label="Add item">
            <button
              type="button"
              onClick={onQuickAdd}
              className="absolute right-5 bottom-5 z-10 grid size-11 place-items-center rounded-full bg-primary-600 text-white shadow-lg hover:bg-primary-700 active:scale-95"
            >
              <Plus size={20} />
            </button>
          </Tooltip>
        )}

      {/* Draggable board ↔ log boundary — only meaningful in the List view
          (collapsed has no body; a maximized lens hides the log entirely). */}
      {!collapsed && !maximized && (
        <ResizeHandle axis="y" onPointerDown={onResizeStart} />
      )}
    </div>
  );
}
