import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { isMac } from "../lib/platform";

interface Props {
  /** The small uppercase label naming the page. */
  label: string;
  /** When set, a "Back" button + splitter precede the label. */
  onBack?: () => void;
  /** Right-aligned content (the DailyTasks toggle, a Restore button, …). */
  right?: ReactNode;
  /**
   * Keep the bar mounted on macOS (where the back + label normally move to the
   * unified titlebar and this bar is dropped). Used by DetailPage's read-only
   * state, which must keep the bar to host Restore even on mac. When kept on
   * mac, the back + label are still hidden — only `right` shows.
   */
  keepOnMac?: boolean;
  /** Horizontal padding utility (defaults to px-6; BoardPane needs px-8). */
  pad?: string;
}

// The fixed (non-scrolling) top bar shared by the full-page views: an optional
// Back button + splitter, the page label, and a right-aligned slot. On macOS the
// back + label live in the unified titlebar (see TitleBar / App), so this in-pane
// header is dropped there unless `keepOnMac` is set (SPEC#layout).
export function PageHeader({
  label,
  onBack,
  right,
  keepOnMac = false,
  pad = "px-6",
}: Props) {
  if (isMac && !keepOnMac) return null;
  const showLabel = !isMac;
  return (
    <div
      className={`flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 ${pad}`}
    >
      {showLabel && onBack && (
        <>
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
          >
            <ArrowLeft size={16} /> Back
          </button>
          <span className="h-4 w-px bg-slate-300" />
        </>
      )}
      {showLabel && (
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          {label}
        </span>
      )}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}
