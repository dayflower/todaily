import { ArrowLeft } from "lucide-react";

interface Props {
  /**
   * The section label (e.g. "Todo" / "Daily notes" / "Wiki" / "Meeting notes"),
   * hoisted out of the in-pane mini-header into the titlebar on macOS.
   */
  label: string;
  /**
   * When set, the titlebar renders a "← Back │ <label>" header (the sub-page's
   * own header is dropped on mac); when absent it shows just the label, as the
   * board / notes modes do.
   */
  onBack?: () => void;
}

// macOS unified titlebar (rendered only on darwin — see App.tsx). The native
// titlebar is hidden via `titleBarStyle: "hiddenInset"` in the main process, so
// the renderer paints this full-width primary-tinted bar across the top. The
// whole strip is a drag region (`-webkit-app-region: drag`); interactive bits
// (the Back button) opt out via `no-drag`. The left padding (`pl-24`) clears
// the inset traffic-light buttons with a small gap (they sit beyond the rail
// width, so the label starts just to their right).
export function TitleBar({ label, onBack }: Props) {
  return (
    <div
      className="flex h-[38px] shrink-0 items-center gap-3 bg-primary-100 pl-24"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    >
      {onBack && (
        <>
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1 text-primary-700 text-sm hover:text-primary-900"
            style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
          >
            <ArrowLeft size={16} /> Back
          </button>
          <span className="h-4 w-px bg-primary-300" />
        </>
      )}
      <span className="font-semibold text-primary-700 text-xs uppercase tracking-wide">
        {label}
      </span>
    </div>
  );
}
