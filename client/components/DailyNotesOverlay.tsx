import { ChevronDown, ChevronRight } from "lucide-react";
import { MarkdownEditor } from "./MarkdownEditor";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The day's free-form Markdown document (PLAN-DAILY-NOTES §1.1). */
  value: string;
  /** Debounced autosave of the edited body (App round-trips to the store). */
  onChange: (body: string) => void;
  /** Whether the overlay is collapsed to its one-line handle (editor hidden). */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

// The daily-notes overlay (PLAN-DAILY-NOTES Phase 4): the Notes-mode companion
// to BoardPane. It floats down from the top of the main column over the
// activity log (positioned by its `absolute` root) and — like the List-view
// board — never maximizes: it is capped at `min(content, 70vh)` so log entries
// stay visible beneath it (referenceable while writing). Collapsed, it shows
// only the one-line handle. The composer below stays exposed in both states.
export function DailyNotesOverlay({
  value,
  onChange,
  collapsed,
  onToggleCollapsed,
}: Props) {
  return (
    <div className="absolute inset-x-0 top-0 z-20 flex flex-col border-slate-200 border-b bg-white shadow-xs">
      {/* Fixed min-height so the collapse chevron holds its vertical position
          whether expanded or collapsed (mirrors BoardPane's handle). */}
      <div className="flex min-h-12 items-center gap-3 px-4 py-2">
        <Tooltip label={collapsed ? "Show daily notes" : "Hide daily notes"}>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 text-sm hover:text-slate-900"
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
            <span>Daily notes</span>
          </button>
        </Tooltip>
      </div>

      {/* The notes document. Capped at 70vh (then scrolls) so the log stays
          visible beneath — this is what makes it referenceable while writing. */}
      {!collapsed && (
        <div className="max-h-[70vh] overflow-y-auto px-4 pb-3">
          <MarkdownEditor
            value={value}
            onChange={onChange}
            bordered={false}
            minHeight="12rem"
            placeholder="Write up the day…"
            textClassName="text-base text-slate-700"
          />
        </div>
      )}
    </div>
  );
}
