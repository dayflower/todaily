import { ListChecks, Settings, Sunset } from "lucide-react";

interface Props {
  /** Go home / back to the board (the app-mark click target). */
  onHome: () => void;
  /**
   * End-of-day (SPEC §5.10 / §5.1): export the day's activity log, clear it, and
   * archive all done items (moved here from the old toolbar).
   */
  onEndOfDay: () => void;
  /** Open settings — pick the vault folder (PLAN-FILE-STORAGE Phase 5.1). */
  onSettings: () => void;
}

// The thin left icon rail (SPEC §5.10): always present — including loading and
// detail routes. App mark on top (home); settings + End of day on the bottom.
// Icons are placeholders; no text labels — icon + tooltip only.
export function Rail({ onHome, onEndOfDay, onSettings }: Props) {
  return (
    <nav className="flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-100 py-3">
      <button
        type="button"
        onClick={onHome}
        aria-label="Todaily"
        title="Todaily"
        className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-600 hover:bg-slate-200"
      >
        <ListChecks size={20} />
      </button>
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={onSettings}
          aria-label="Settings"
          title="Choose the vault folder"
          className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-200"
        >
          <Settings size={20} />
        </button>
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
