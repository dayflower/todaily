import { Check } from "lucide-react";
import { Tooltip } from "./Tooltip";

// Quick done-toggle checkbox shared by ItemRow, DetailPage, and DailyTaskPane.
// Two axes of variation: `size` ("md" on rows/detail, "sm" in the dailyTask pane)
// and `readOnly` (archived detail twin renders a non-interactive <span>). The
// `dropped` state disables the toggle (status pill is then the only way to move
// off "dropped"); dailyTasks have no dropped state so they omit it.

interface DoneCheckboxProps {
  done: boolean;
  onToggle: () => void;
  /** Disable the toggle: a dropped item moves status only via the pill. */
  dropped?: boolean;
  /** Render a non-interactive <span> (archived/read-only detail). */
  readOnly?: boolean;
  /** "md" (size-5) on rows and detail; "sm" (size-4) in the dailyTask pane. */
  size?: "sm" | "md";
}

export function DoneCheckbox({
  done,
  onToggle,
  dropped = false,
  readOnly = false,
  size = "md",
}: DoneCheckboxProps) {
  const box = size === "sm" ? "size-4" : "size-5";
  const checkSize = size === "sm" ? 11 : 14;

  if (readOnly) {
    return (
      <span
        className={[
          box,
          "shrink-0 rounded border-2 grid place-items-center",
          done
            ? "bg-primary-500 border-primary-500 text-white"
            : "border-slate-300",
        ].join(" ")}
      >
        {done && <Check size={checkSize} strokeWidth={3} />}
      </span>
    );
  }

  return (
    <Tooltip
      label={dropped ? "Dropped" : done ? "Mark as not done" : "Mark as done"}
    >
      <button
        type="button"
        disabled={dropped}
        // Stop propagation (like StarButton) so a click never bubbles into a
        // row-level onClick — HorizonRow's whole row is an open-detail target.
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={[
          box,
          "shrink-0 rounded border-2 grid place-items-center transition-colors duration-150",
          done
            ? "cursor-pointer bg-primary-500 border-primary-500 text-white active:scale-90"
            : dropped
              ? "cursor-not-allowed border-slate-200 bg-slate-50"
              : "cursor-pointer border-slate-300 hover:border-slate-400 active:scale-90",
        ].join(" ")}
      >
        {done && (
          <Check
            size={checkSize}
            strokeWidth={3}
            className="animate-check-pop"
          />
        )}
      </button>
    </Tooltip>
  );
}
