import type { Filters } from "../mock/selectors";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type View,
} from "../mock/types";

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
}

export function Toolbar({
  horizon,
  onHorizon,
  view,
  onView,
  filters,
  onFilters,
}: Props) {
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur">
      <span className="font-bold text-slate-800">Todaily</span>

      {/* horizon selector — pick a single horizon (list/kanban) or the
          all-horizons board. Picking a horizon tab leaves the board mode. */}
      <nav className="flex gap-1 text-sm">
        {HORIZON_ORDER.map((h) => (
          <button
            key={h}
            type="button"
            onClick={() => onHorizon(h)}
            className={[
              "rounded-lg px-3 py-1",
              view !== "horizon" && horizon === h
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
            view === "horizon"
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
          view === "horizon" ? "opacity-50" : "",
        ].join(" ")}
      >
        {(["list", "kanban"] as View[]).map((v) => (
          <button
            key={v}
            type="button"
            disabled={view === "horizon"}
            onClick={() => onView(v)}
            className={[
              "rounded-md px-3 py-1",
              view === v ? "bg-white shadow text-slate-800" : "text-slate-500",
              view === "horizon" ? "cursor-not-allowed" : "",
            ].join(" ")}
          >
            {VIEW_LABEL[v]}
          </button>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <input
          value={filters.search}
          onChange={(e) => onFilters({ ...filters, search: e.target.value })}
          placeholder="Search…"
          className="w-40 rounded-lg border border-slate-200 px-3 py-1 text-sm focus:border-blue-300 focus:outline-none"
        />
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
        <button
          type="button"
          onClick={() => onFilters({ ...filters, hideDone: !filters.hideDone })}
          className={[
            "rounded-lg px-2.5 py-1 text-sm",
            filters.hideDone
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:bg-slate-100",
          ].join(" ")}
        >
          Hide done
        </button>
      </div>
    </header>
  );
}
