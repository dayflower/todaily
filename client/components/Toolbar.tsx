import { Archive, ArchiveX, Plus, Upload } from "lucide-react";
import { type RefObject, useState } from "react";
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
  /** Manual end-of-day archive of all `done` items (SPEC §5.1 / §8). */
  onArchiveDone: () => void;
  /** One-way export of the current items to disk (SPEC §8). */
  onExport: () => void;
  /** Create a new top-level task from the quick-capture input (SPEC §8). */
  onCreate: (title: string) => void;
  /** The quick-capture input, focused by the global hotkey (SPEC §6.3). */
  quickCaptureRef: RefObject<HTMLInputElement | null>;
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
  onArchiveDone,
  onExport,
  onCreate,
  quickCaptureRef,
}: Props) {
  // Quick-capture input is uncontrolled-by-App: it owns its draft and clears on
  // submit, so a created item doesn't echo back into the field.
  const [draft, setDraft] = useState("");
  const submitDraft = () => {
    const title = draft.trim();
    if (!title) return;
    onCreate(title);
    setDraft("");
  };
  return (
    <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur">
      <span className="font-bold text-slate-800">Todaily</span>

      {/* Quick capture — type a title and press Enter to create a top-level task
          in the current horizon. The global hotkey focuses this input (SPEC §6.3,
          §8 "where to add a new item"). */}
      <div className="relative">
        <Plus
          size={14}
          className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-2 text-slate-400"
        />
        <input
          ref={quickCaptureRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submitDraft();
            else if (e.key === "Escape") setDraft("");
          }}
          placeholder="Add a task…"
          aria-label="Add a task"
          className="w-48 rounded-lg border border-slate-200 py-1 pr-3 pl-7 text-sm focus:border-blue-300 focus:outline-none"
        />
      </div>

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
        {/* Actions (SPEC §5.1): manual end-of-day archive of done items, and a
            one-way export to disk. Export is a no-op outside `ipc` mode. */}
        <button
          type="button"
          onClick={onArchiveDone}
          aria-label="Archive done"
          title="Archive done items"
          className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100"
        >
          <ArchiveX size={16} />
          <span>Archive done</span>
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
