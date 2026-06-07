import { ListChecks, Settings, Sunset } from "lucide-react";

interface Props {
  /**
   * End-of-day (SPEC §5.10 / §5.1): export the day's activity log, clear it, and
   * archive all done items (moved here from the old toolbar).
   */
  onEndOfDay: () => void;
  /** Open the settings page (PLAN-FILE-STORAGE Phase 5.1). */
  onSettings: () => void;
}

// The thin left icon rail (SPEC §5.10): always present — including loading and
// detail routes. App mark on top (static brand, not a control); settings +
// End of day on the bottom. Icons are placeholders; no text labels — icon +
// tooltip only.
export function Rail({ onEndOfDay, onSettings }: Props) {
  return (
    <nav className="relative z-30 flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-100 py-3">
      {/* App mark: a static brand badge, not a button — hover reveals the name
          via a styled tooltip (native `title` is unreliable in Electron). */}
      <div className="group relative">
        <div className="grid size-9 place-items-center rounded-lg bg-slate-900 text-white">
          <ListChecks size={20} />
        </div>
        <span className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
          Todaily
        </span>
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
