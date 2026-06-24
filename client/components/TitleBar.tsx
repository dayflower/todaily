import { ChevronLeft, ChevronRight, PanelRight } from "lucide-react";
import { Tooltip } from "./Tooltip";

interface Props {
  /**
   * The section label (e.g. "Todo" / "Daily notes" / "Wiki" / "Daily task notes"),
   * hoisted out of the in-pane mini-header into the titlebar on macOS.
   */
  label: string;
  /**
   * Back navigation for a sub-page (its own in-pane header is dropped on mac).
   * Drives the browser-style back chevron: live when set, disabled when absent
   * (board / notes modes), so the chevron is always shown and never reflows.
   */
  onBack?: () => void;
  /**
   * The working-day date as a compact YYYYMMDD stamp, fixed when `Start day`
   * opens the session (derived from `session.startedAt` — SPEC#persistence).
   * Undefined before a session exists, so nothing is shown until the day locks in.
   */
  workspaceDate?: string;
  /** Whether the right-hand Daily tasks pane is shown (toggle sits at the right). */
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}

// macOS unified titlebar (rendered only on darwin — see App.tsx). The native
// titlebar is hidden via `titleBarStyle: "hiddenInset"` in the main process, so
// the renderer paints this full-width primary-tinted bar across the top. The
// whole strip is a drag region (`-webkit-app-region: drag`); interactive bits
// (the Back button) opt out via `no-drag`. The left padding (`pl-24`) clears
// the inset traffic-light buttons with a small gap (they sit beyond the rail
// width, so the label starts just to their right).
export function TitleBar({
  label,
  onBack,
  workspaceDate,
  dailyTasksVisible,
  onToggleDailyTasks,
}: Props) {
  return (
    <div
      className="flex h-[38px] shrink-0 items-center gap-3 bg-primary-100 pl-24 pr-2"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    >
      {/* Browser-style back/forward chevrons: ‹ › <date-chip> <label>. Both are
          always present so the row never shifts. Back is live only on pages with a
          back target (otherwise disabled); forward has no target in this app, so it
          is permanently disabled — it reads as a familiar nav affordance. Disabled
          buttons drop the drag-region opt-out so their dead area stays draggable. */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={onBack}
          disabled={!onBack}
          aria-label="Back"
          className="grid size-7 place-items-center rounded-lg enabled:cursor-pointer enabled:text-primary-700 enabled:hover:bg-primary-200 disabled:cursor-default disabled:text-primary-300"
          style={
            onBack
              ? ({ WebkitAppRegion: "no-drag" } as React.CSSProperties)
              : undefined
          }
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          disabled
          aria-label="Forward"
          className="grid size-7 cursor-default place-items-center rounded-lg text-primary-300"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {/* The working-day stamp, rendered as a soft tonal chip (a tint up from
          the bar's own `bg-primary-100`) rather than the accent-filled Horizon
          pill — it's a passive stamp, not a control, so it stays quiet. The
          square `rounded-md` (vs a full pill) reinforces "label, not button".
          Its fill carries the grouping, so no dividers flank it. Absent before a
          session starts — the day isn't locked in yet. */}
      {workspaceDate && (
        <span className="rounded-md bg-primary-300/70 px-2.5 py-1 font-medium text-primary-600 text-xs uppercase tracking-wide tabular-nums">
          {workspaceDate}
        </span>
      )}
      <span className="font-semibold text-primary-700 text-xs uppercase tracking-wide">
        {label}
      </span>
      {/* Show/hide the right-hand Daily tasks pane — pushed to the far right of the
          titlebar (`ml-auto`). Opts out of the drag region so the click registers. */}
      <Tooltip
        label={
          dailyTasksVisible ? "Hide Daily tasks pane" : "Show Daily tasks pane"
        }
      >
        <button
          type="button"
          onClick={onToggleDailyTasks}
          aria-pressed={dailyTasksVisible}
          className={[
            "ml-auto grid size-7 cursor-pointer place-items-center rounded-lg",
            dailyTasksVisible
              ? "text-primary-700 hover:bg-primary-200"
              : "text-primary-400 hover:bg-primary-200 hover:text-primary-600",
          ].join(" ")}
          style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
        >
          <PanelRight size={16} />
        </button>
      </Tooltip>
    </div>
  );
}
