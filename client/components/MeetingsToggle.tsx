import { PanelRight } from "lucide-react";
import { Tooltip } from "./Tooltip";

interface Props {
  /** Whether the Meetings pane is currently shown. */
  visible: boolean;
  onToggle: () => void;
  className?: string;
}

// Show/hide toggle for the right-hand Meetings pane, sized to sit at the right
// end of a light in-pane header (the off-mac placement — on macOS the same
// control lives in the unified titlebar). Tinted when the pane is visible.
export function MeetingsToggle({ visible, onToggle, className = "" }: Props) {
  return (
    <Tooltip label={visible ? "Hide Meetings pane" : "Show Meetings pane"}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={visible}
        className={[
          "grid size-7 cursor-pointer place-items-center rounded-lg transition-colors duration-150 active:scale-95",
          visible
            ? "bg-primary-100 text-primary-700"
            : "text-slate-400 hover:bg-slate-100 hover:text-slate-600",
          className,
        ].join(" ")}
      >
        <PanelRight size={16} />
      </button>
    </Tooltip>
  );
}
