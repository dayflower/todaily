import {
  Archive,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  GalleryHorizontalEnd,
  ListChevronsDownUp,
  ListChevronsUpDown,
  ListTree,
  Plus,
  Refrigerator,
  ScanEye,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Filters, HorizonOccupancy } from "../domain/selectors";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Status,
  type View,
} from "../domain/types";
import { isMac } from "../lib/platform";
import { ShortcutId, shortcutLabel } from "../lib/shortcuts";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { StatusFilterMenu } from "./StatusFilterMenu";
import { Tooltip } from "./Tooltip";

const VIEW_LABEL: Record<View, string> = {
  list: "List",
  kanban: "Kanban",
  horizon: "Horizon",
};

// Append a binding's display string to a tooltip label (e.g. "Archived · ⌘⇧A").
function withKey(label: string, id: string): string {
  const key = shortcutLabel(id, isMac);
  return key ? `${label} · ${key}` : label;
}

// One-line summary shown on the collapse handle (SPEC#timeline), scoped to the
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
  /** All-horizons board status filter (Horizon view only); null = all statuses. */
  horizonStatusFilter: Status | null;
  onHorizonStatusFilter: (s: Status | null) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  /** Whether the read-only Archived view is active. */
  archived: boolean;
  /** Select the Archived view (radio peer of the horizon tabs / Cold). */
  onSelectArchived: () => void;
  /** Whether the Cold view is active (an active horizon, reached by its icon). */
  cold: boolean;
  /** Select the Cold view (radio peer of the horizon tabs / Archived). */
  onSelectCold: () => void;
  /** Whether every expandable list row is open — sets the bulk-toggle icon/label. */
  allExpanded: boolean;
  /**
   * Bulk expand/collapse all list rows. Undefined when nothing is expandable
   * (no children, no detail bodies) — the control is then hidden. List view only.
   */
  onToggleExpandAll?: () => void;
  /**
   * Sink done rows to the bottom of the current List tab (a one-shot manual
   * reorder). Undefined when nothing would move (no done row above an open one)
   * — the control is then hidden. List view only.
   */
  onSortDoneToBottom?: () => void;
  /** Whether the overlay is collapsed to its handle (board hidden). */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Horizon-scoped summary for the collapse handle. */
  summary: BoardSummary;
  /** DailyTasks-pane visibility + toggle (hosted at the header's right edge off-mac). */
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
  /** The board body (List / Kanban / Horizon / Archived) rendered by App. */
  children: ReactNode;
  /** FAB — shown only in list view; calls back to open the inline add row. */
  onQuickAdd?: () => void;
  /** Whether the inline add row is currently open (hides the FAB while active). */
  quickAdding?: boolean;
}

// The TODO board pane (SPEC#timeline): the upper, flex-1 region of the Main pane
// — it fills the space above the activity log, which sits below it as a
// fixed-height pane (in-flow, not floating — so its scroll container can't crop
// the board's menus). The board-specific controls (horizon nav + horizon board,
// list/kanban toggle, Archived toggle, Star filter) ride its header. Collapsed,
// it shrinks to just its one-line handle and the log takes the column. End of
// day is NOT here — it moved to the rail.
export function BoardPane({
  horizon,
  onHorizon,
  horizonStatus,
  view,
  onView,
  showHorizonSubtasks,
  onToggleHorizonSubtasks,
  horizonStatusFilter,
  onHorizonStatusFilter,
  filters,
  onFilters,
  archived,
  onSelectArchived,
  cold,
  onSelectCold,
  allExpanded,
  onToggleExpandAll,
  onSortDoneToBottom,
  collapsed,
  onToggleCollapsed,
  summary,
  dailyTasksVisible,
  onToggleDailyTasks,
  children,
  onQuickAdd,
  quickAdding,
}: Props) {
  return (
    <div
      className={[
        "relative flex flex-col border-slate-200 border-b bg-white",
        // Expanded, the board is the column's flex-1 filler (the log below is a
        // fixed-height pane); collapsed, it shrinks to its handle.
        collapsed ? "shrink-0" : "min-h-0 flex-1",
      ].join(" ")}
    >
      {/* Column header mirroring the right-pane "DailyTasks" label, so the left
          and right columns share a same-height, same-styled top heading. On
          macOS the label lives in the unified titlebar instead (see TitleBar),
          so this in-pane header is dropped there. */}
      {!isMac && (
        // px-8 (not the px-6 of other in-pane gutters) so the "Todo" label lines
        // up with the "Activity" header stacked below it in the same column: that
        // header is px-3 but its label is pushed right by a leading collapse
        // chevron (size-14) + gap-1.5 — 12 + 14 + 6 = 32px = px-8.
        <div className="flex h-11 shrink-0 items-center border-slate-200 border-b px-8">
          <h2 className="font-semibold text-slate-400 text-xs uppercase tracking-wide">
            Todo
          </h2>
          <DailyTasksToggle
            visible={dailyTasksVisible}
            onToggle={onToggleDailyTasks}
            className="ml-auto"
          />
        </div>
      )}

      {/* Fixed min-height so the collapse handle's chevron sits at the same
          vertical position whether the controls row is shown (expanded) or not
          (collapsed) — otherwise the handle jumps as the row height changes. */}
      <div className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
        {/* Collapse handle + horizon-scoped summary. */}
        <Tooltip
          label={withKey(
            collapsed ? "Show board" : "Hide board",
            ShortcutId.BoardToggle,
          )}
        >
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
            {/* horizon selector — Today / Week / Someday, plus Cold and Archived
                (their icons live in the right cluster), form one
                mutually-exclusive selection. Picking a horizon here leaves Cold
                and Archived. */}
            <nav className="flex gap-1 text-sm">
              {HORIZON_ORDER.map((h) => {
                const occ = horizonStatus[h] ?? "empty";
                const selected =
                  !archived && view !== "horizon" && horizon === h;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onHorizon(h)}
                    className={[
                      "flex items-center gap-1.5 rounded-lg px-3 py-1 transition-colors duration-150",
                      selected
                        ? "bg-primary-600 text-white"
                        : "text-slate-500 hover:bg-slate-100",
                    ].join(" ")}
                  >
                    {HORIZON_LABEL[h]}
                    {/* Occupancy indicator: a red dot flags an unfinished
                        starred item (the urgent cue), an amber dot means other
                        open items, a check means all done (clear completion
                        cue, in currentColor so it adapts to the active button's
                        white text rather than fighting the amber primary),
                        nothing means empty. Wrapped in a fixed-size box so
                        button widths stay steady across states. */}
                    <span
                      aria-hidden
                      className="grid size-3.5 place-items-center"
                    >
                      {occ === "starred" ? (
                        // The red dot must read on both the white unselected tab
                        // and the selected tab's amber-primary fill, where any
                        // red blends into the warm background — so it goes pure
                        // white when selected (matching the tab's white text),
                        // red-500 otherwise.
                        <span
                          className={[
                            "size-1.5 rounded-full animate-fade-in",
                            selected ? "bg-white" : "bg-red-500",
                          ].join(" ")}
                        />
                      ) : occ === "open" ? (
                        <span className="size-1.5 rounded-full bg-amber-400 animate-fade-in" />
                      ) : occ === "done" ? (
                        <Check
                          size={12}
                          className="opacity-60 animate-fade-in"
                        />
                      ) : null}
                    </span>
                  </button>
                );
              })}
              {/* All-horizons board — a view switch, not a horizon, so it's an
                  icon-only button (set apart from the Today/Week/Someday tabs
                  it sits beside). */}
              <Tooltip
                label={withKey(VIEW_LABEL.horizon, ShortcutId.HorizonAll)}
              >
                <button
                  type="button"
                  onClick={() => onView("horizon")}
                  aria-label={VIEW_LABEL.horizon}
                  aria-pressed={!archived && view === "horizon"}
                  className={[
                    "grid size-8 place-items-center rounded-lg border transition-colors duration-150 active:scale-95",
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

            {/* list / kanban toggle — disabled on the all-horizons board (no
                single horizon to lay out) and on the restore-only Cold / Archived
                views. */}
            <div
              className={[
                "relative grid grid-cols-2 rounded-lg bg-slate-100 p-0.5 text-sm",
                view === "horizon" || archived || cold ? "opacity-50" : "",
              ].join(" ")}
            >
              {/* The selected segment is a single white pill that slides between
                  the two cells (each an equal grid column) instead of the bg
                  jumping per-button. Hidden when no list/kanban lens is active
                  (the all-horizons board / Cold / Archived), where neither is
                  selected. */}
              {!archived && !cold && view !== "horizon" && (
                <span
                  aria-hidden
                  className="absolute inset-y-0.5 left-0.5 w-[calc(50%-0.125rem)] rounded-md bg-white shadow transition-transform duration-200 ease-out"
                  style={{
                    transform:
                      view === "kanban" ? "translateX(100%)" : "translateX(0)",
                  }}
                />
              )}
              {(["list", "kanban"] as View[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={view === "horizon" || archived || cold}
                  onClick={() => onView(v)}
                  className={[
                    "relative z-10 rounded-md px-3 py-1 transition-colors duration-150",
                    !archived && !cold && view === v
                      ? "text-slate-800"
                      : "text-slate-500",
                    view === "horizon" || archived || cold
                      ? "cursor-not-allowed"
                      : "",
                  ].join(" ")}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>

            {/* bulk expand/collapse — list view only (the only lens with
                per-row chevrons), and only when something is expandable. One
                toggle: expand all when any row is closed, collapse all when
                they're all open. */}
            {view === "list" && !archived && !cold && onToggleExpandAll && (
              <Tooltip label={allExpanded ? "Collapse all" : "Expand all"}>
                <button
                  type="button"
                  onClick={onToggleExpandAll}
                  aria-label={allExpanded ? "Collapse all" : "Expand all"}
                  aria-pressed={allExpanded}
                  className="grid size-8 place-items-center rounded-lg text-slate-400 transition-colors duration-150 hover:bg-slate-100 active:scale-95"
                >
                  {allExpanded ? (
                    <ListChevronsDownUp size={16} />
                  ) : (
                    <ListChevronsUpDown size={16} />
                  )}
                </button>
              </Tooltip>
            )}

            {/* sink finished to bottom — list view only, shown only when the
                reorder would move something (open → done → dropped bands). A
                one-shot action (not a toggle), so no pressed state. */}
            {view === "list" && !archived && !cold && onSortDoneToBottom && (
              <Tooltip label="Sort finished to bottom">
                <button
                  type="button"
                  onClick={onSortDoneToBottom}
                  aria-label="Sort finished to bottom"
                  className="grid size-8 place-items-center rounded-lg text-slate-400 transition-colors duration-150 hover:bg-slate-100 active:scale-95"
                >
                  <ArrowDownToLine size={16} />
                </button>
              </Tooltip>
            )}

            {/* subtasks toggle — only meaningful on the all-horizons board,
                where it adds each subtask to its own horizon column (with a
                breadcrumb back to its project). Shown only there. */}
            {view === "horizon" && !archived && (
              <Tooltip label="Show subtasks on the horizon board">
                <button
                  type="button"
                  onClick={onToggleHorizonSubtasks}
                  aria-pressed={showHorizonSubtasks}
                  className={[
                    "flex items-center gap-1 rounded-lg border px-3 py-1 text-sm transition-colors duration-150 active:scale-95",
                    showHorizonSubtasks
                      ? "border-primary-600 bg-white text-primary-700"
                      : "border-transparent text-slate-500 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <ListTree size={14} />
                  Subtasks
                </button>
              </Tooltip>
            )}

            {/* status filter — all-horizons board only. Narrows the board to a
                single status across every horizon (e.g. "everything I'm Waiting
                on"); status is an axis orthogonal to horizon, so this is a slice,
                not a horizon selection (SPEC#status-and-horizon). The List /
                Kanban lenses already surface status per row / column, so it's
                offered only here. */}
            {view === "horizon" && !archived && (
              <StatusFilterMenu
                value={horizonStatusFilter}
                onChange={onHorizonStatusFilter}
              />
            )}

            <div className="ml-auto flex items-center gap-2">
              {/* Cold and Archived — selection peers of the horizon tabs (one
                  mutually-exclusive group), reached by their own icons rather
                  than a tab. Cold is an ordinary active horizon kept off the
                  tabs (SPEC#layout); Archived is the read-only terminal view.
                  Both are radio, not toggle: clicking the active one is a no-op;
                  you leave by picking another selection. */}
              <Tooltip label="Cold">
                <button
                  type="button"
                  onClick={onSelectCold}
                  aria-pressed={cold}
                  className={[
                    "grid size-8 place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                    cold
                      ? "bg-primary-600 text-white"
                      : "text-slate-400 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <Refrigerator size={16} />
                </button>
              </Tooltip>
              <Tooltip label={withKey("Archived", ShortcutId.ArchivedToggle)}>
                <button
                  type="button"
                  onClick={onSelectArchived}
                  aria-pressed={archived}
                  className={[
                    "grid size-8 place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                    archived
                      ? "bg-primary-600 text-white"
                      : "text-slate-400 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <Archive size={16} />
                </button>
              </Tooltip>
              <Tooltip
                label={withKey(
                  filters.hideDone
                    ? "Hiding finished — click to show all"
                    : "Hide finished (done & dropped)",
                  ShortcutId.HideDoneToggle,
                )}
              >
                <button
                  type="button"
                  onClick={() =>
                    onFilters({ ...filters, hideDone: !filters.hideDone })
                  }
                  aria-pressed={filters.hideDone}
                  className={[
                    "grid size-8 place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                    filters.hideDone
                      ? "bg-emerald-100 text-emerald-700"
                      : "text-slate-400 hover:bg-slate-100",
                  ].join(" ")}
                >
                  <ScanEye size={16} />
                </button>
              </Tooltip>
              <Tooltip
                label={withKey(
                  filters.starredOnly
                    ? "Showing starred only — click to show all"
                    : "Show starred only",
                  ShortcutId.StarToggle,
                )}
              >
                <button
                  type="button"
                  onClick={() =>
                    onFilters({ ...filters, starredOnly: !filters.starredOnly })
                  }
                  aria-pressed={filters.starredOnly}
                  className={[
                    "rounded-lg px-2.5 py-1 text-sm transition-colors duration-150 active:scale-95",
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

      {/* Board body — fills the space above the log and scrolls internally. The
          board↔log boundary now lives on the log pane below (it owns the
          fixed height), so the board has no resize handle of its own. */}
      {!collapsed && (
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      )}

      {/* FAB — list view only, hidden while the inline add row is open so it
          doesn't overlap. Positioned absolute within this `relative` wrapper so
          it stays pinned to the corner regardless of scroll position. */}
      {!collapsed &&
        !archived &&
        !cold &&
        view === "list" &&
        onQuickAdd &&
        !quickAdding && (
          <Tooltip label={withKey("Add item", ShortcutId.ItemNew)}>
            <button
              type="button"
              onClick={onQuickAdd}
              className="absolute right-5 bottom-5 z-10 grid size-11 place-items-center rounded-full bg-primary-600 text-white shadow-lg hover:bg-primary-700 active:scale-95"
            >
              <Plus size={20} />
            </button>
          </Tooltip>
        )}
    </div>
  );
}
