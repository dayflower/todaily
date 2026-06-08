import {
  ListChecks,
  NotebookPen,
  Settings,
  Sun,
  Sunrise,
  Sunset,
} from "lucide-react";
import type { MainMode } from "../domain/types";

interface Props {
  /**
   * End-of-day (SPEC §5.10 / §5.1): export the day's activity log, clear it, and
   * archive all done items (moved here from the old toolbar).
   */
  onEndOfDay: () => void;
  /**
   * Whether the most recent end-of-day can still be undone (SPEC §5.10) — shows
   * the undo affordance only when true.
   */
  canUndoEndOfDay: boolean;
  /** Undo the most recent end-of-day: restore the day's logs / meetings / notes. */
  onUndoEndOfDay: () => void;
  /** Open the settings page (PLAN-FILE-STORAGE Phase 5.1). */
  onSettings: () => void;
  /**
   * The active main-column mode (PLAN-DAILY-NOTES Phase 4): `todo` floats the
   * TODO board over the log, `notes` floats the daily-notes document instead.
   */
  mode: MainMode;
  onMode: (mode: MainMode) => void;
}

// The thin left icon rail (SPEC §5.10): always present — including loading and
// detail routes. App mark on top (static brand, not a control); a Todo/Notes
// mode toggle in the middle; settings + End of day on the bottom. Icons are
// placeholders; no text labels — icon + tooltip only.
export function Rail({
  onEndOfDay,
  canUndoEndOfDay,
  onUndoEndOfDay,
  onSettings,
  mode,
  onMode,
}: Props) {
  return (
    <nav className="relative z-30 flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-100 py-3">
      {/* Top cluster: the brand mark with the mode toggle pinned directly below
          it, so the Todo/Notes switch sits near the top of the rail rather than
          floating in the middle. */}
      <div className="flex flex-col items-center gap-4">
        {/* App mark: a static dark brand badge, not a button. The square holds
            its place in the rail; on hover the badge slides out to the right,
            revealing the "todaily" name (the icon stays put). */}
        <div className="group relative size-9">
          <div className="absolute top-0 left-0 z-50 flex h-9 w-9 items-center overflow-hidden rounded-lg bg-slate-900 text-white shadow-sm transition-all duration-300 ease-out group-hover:w-32 group-hover:shadow-lg">
            <span className="grid size-9 shrink-0 place-items-center">
              <Sun size={20} />
            </span>
            <span className="whitespace-nowrap pr-3 font-medium text-sm">
              todaily
            </span>
          </div>
        </div>
        {/* Mode toggle (PLAN-DAILY-NOTES Phase 4): pick which companion overlay
            floats over the activity log — the TODO board or the daily-notes
            document. The selected one gets a soft primary tint (distinct from the
            saturated brand badge above); the log + composer stay. */}
        <div className="flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={() => onMode("todo")}
            aria-label="Todo"
            title="Todo board"
            aria-pressed={mode === "todo"}
            className={[
              "grid size-9 cursor-pointer place-items-center rounded-lg",
              mode === "todo"
                ? "bg-primary-100 text-primary-700"
                : "text-slate-500 hover:bg-slate-200",
            ].join(" ")}
          >
            <ListChecks size={20} />
          </button>
          <button
            type="button"
            onClick={() => onMode("notes")}
            aria-label="Notes"
            title="Daily notes"
            aria-pressed={mode === "notes"}
            className={[
              "grid size-9 cursor-pointer place-items-center rounded-lg",
              mode === "notes"
                ? "bg-primary-100 text-primary-700"
                : "text-slate-500 hover:bg-slate-200",
            ].join(" ")}
          >
            <NotebookPen size={20} />
          </button>
        </div>
      </div>
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onSettings}
          aria-label="Settings"
          title="Settings"
          className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-200"
        >
          <Settings size={20} />
        </button>
        {/* Undo end-of-day (SPEC §5.10): only shown once an EOD has run and its
            snapshot is still available — restores the day's logs / meetings /
            notes (archived items stay archived). */}
        {canUndoEndOfDay && (
          <button
            type="button"
            onClick={onUndoEndOfDay}
            aria-label="Undo end of day"
            title="Undo end of day — restore the day's log, meetings, and notes"
            className="grid size-9 cursor-pointer place-items-center rounded-lg text-primary-600 hover:bg-primary-100"
          >
            <Sunrise size={20} />
          </button>
        )}
        <button
          type="button"
          onClick={onEndOfDay}
          aria-label="End of day"
          title="Export the day's log, then clear it and archive done items"
          className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-200"
        >
          <Sunset size={20} />
        </button>
      </div>
    </nav>
  );
}
