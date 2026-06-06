import { Archive, CalendarCheck, Upload } from "lucide-react";
import type { Filters } from "../domain/selectors";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type View,
} from "../domain/types";

const VIEW_LABEL: Record<View, string> = {
  list: "List",
  kanban: "Kanban",
  horizon: "Horizon",
};

interface Props {
  horizon: Horizon;
  onHorizon: (h: Horizon) => void;
  view: View;
  onView: (v: View) => void;
  filters: Filters;
  onFilters: (f: Filters) => void;
  /** Whether the read-only Archived view is active. */
  archived: boolean;
  onToggleArchived: () => void;
  /** One-way export of the current items to disk (SPEC §8). */
  onExport: () => void;
  /**
   * End-of-day (SPEC §5.10 / §5.1): export the day's activity log, clear it, and
   * archive all done items (the former standalone Archive-done is folded in).
   */
  onEndOfDay: () => void;
}

export function Toolbar({
  horizon,
  onHorizon,
  view,
  onView,
  filters,
  onFilters,
  archived,
  onToggleArchived,
  onExport,
  onEndOfDay,
}: Props) {
  // Task capture now lives in the activity-log composer (SPEC §5.10), so the
  // toolbar no longer owns a quick-capture input.
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur">
      <span className="font-bold text-slate-800">Todaily</span>

      {/* horizon selector — Today / Week / Someday and Archived form one
          mutually-exclusive selection (the Archived toggle lives in the right
          cluster). Picking a horizon here leaves Archived. */}
      <nav className="flex gap-1 text-sm">
        {HORIZON_ORDER.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => onHorizon(h)}
            className={[
              "rounded-lg px-3 py-1",
              !archived && view !== "horizon" && horizon === h
                ? "bg-slate-800 text-white"
                : "text-slate-500 hover:bg-slate-100",
            ].join(" ")}
          >
            {HORIZON_LABEL[h]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => onView("horizon")}
          className={[
            "rounded-lg border px-3 py-1",
            !archived && view === "horizon"
              ? "border-slate-800 bg-white text-slate-800"
              : "border-transparent text-slate-500 hover:bg-slate-100",
          ].join(" ")}
        >
          {VIEW_LABEL.horizon}
        </button>
      </nav>

      {/* list / kanban toggle — disabled on the all-horizons board, which has
          no single horizon to lay out as a list or kanban. */}
      <span className="h-5 w-px bg-slate-200" />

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
                ? "bg-white shadow text-slate-800"
                : "text-slate-500",
              view === "horizon" || archived ? "cursor-not-allowed" : "",
            ].join(" ")}
          >
            {VIEW_LABEL[v]}
          </button>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-2">
        {/* End of day (SPEC §5.10 / §5.1): export today's activity log to a
            daily-note Markdown file, clear it, and archive all done items.
            `ipc`-only — a no-op notice elsewhere. */}
        <button
          type="button"
          onClick={onEndOfDay}
          aria-label="End of day"
          title="Export the day's log, then clear it and archive done items"
          className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100"
        >
          <CalendarCheck size={16} />
          <span>End of day</span>
        </button>
        <button
          type="button"
          onClick={onExport}
          aria-label="Export"
          title="Export items to a folder"
          className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
        >
          <Upload size={16} />
        </button>
        <span className="h-5 w-px bg-slate-200" />
        <input
          value={filters.search}
          onChange={(e) => onFilters({ ...filters, search: e.target.value })}
          placeholder="Search…"
          className="w-40 rounded-lg border border-slate-200 px-3 py-1 text-sm focus:border-blue-300 focus:outline-none"
        />
        {/* Archived view — a selection peer of the horizon tabs (not a filter),
            placed left of the star. Click again to return. See SPEC §5.1. */}
        <button
          type="button"
          onClick={onToggleArchived}
          aria-label="Archived"
          title="Archived"
          aria-pressed={archived}
          className={[
            "grid size-8 place-items-center rounded-lg",
            archived
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:bg-slate-100",
          ].join(" ")}
        >
          <Archive size={16} />
        </button>
        <button
          type="button"
          onClick={() =>
            onFilters({ ...filters, starredOnly: !filters.starredOnly })
          }
          className={[
            "rounded-lg px-2.5 py-1 text-sm",
            filters.starredOnly
              ? "bg-amber-100 text-amber-700"
              : "text-slate-400 hover:bg-slate-100",
          ].join(" ")}
        >
          ★
        </button>
      </div>
    </header>
  );
}
