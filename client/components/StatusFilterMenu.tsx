import { ChevronDown, Filter } from "lucide-react";
import { createPortal } from "react-dom";
import { STATUS_LABEL, STATUS_ORDER, type Status } from "../domain/types";
import { STATUS_STYLE } from "../lib/visuals";
import { useAnchoredMenu } from "./useAnchoredMenu";

interface Props {
  /** The status the all-horizons board is narrowed to, or null for all. */
  value: Status | null;
  onChange: (s: Status | null) => void;
}

// The all-horizons board's status filter (SPEC#status-and-horizon). A
// click-to-open dropdown styled to match the neighbouring Subtasks toggle (same
// height / border treatment) rather than the row-level status pill — the trigger
// shows the selected status's colored dot + label, or a funnel icon when off.
export function StatusFilterMenu({ value, onChange }: Props) {
  const { open, setOpen, pos, triggerRef, menuRef, menuStyle } =
    useAnchoredMenu("left");
  const active = value !== null;

  return (
    <div className="shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-pressed={active}
        title={
          active
            ? `Filtering by ${STATUS_LABEL[value]} — click to change`
            : "Filter the board by status"
        }
        className={[
          "flex items-center gap-1.5 rounded-lg border px-3 py-1 text-sm transition-colors duration-150 active:scale-95",
          active
            ? "border-primary-600 bg-white text-primary-700"
            : "border-transparent text-slate-500 hover:bg-slate-100",
        ].join(" ")}
      >
        {active ? (
          <span className={`size-2 rounded-full ${STATUS_STYLE[value].dot}`} />
        ) : (
          <Filter size={14} />
        )}
        {active ? STATUS_LABEL[value] : "Status"}
        <ChevronDown size={14} className="opacity-60" />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="animate-pop-in z-50 w-36 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
          >
            {/* "All" clears the filter; each status narrows the board to it. */}
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className={[
                "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50",
                value === null
                  ? "font-semibold text-slate-800"
                  : "text-slate-600",
              ].join(" ")}
            >
              <Filter size={14} className="opacity-60" />
              All statuses
            </button>
            {STATUS_ORDER.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  onChange(s);
                  setOpen(false);
                }}
                className={[
                  "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50",
                  value === s
                    ? "font-semibold text-slate-800"
                    : "text-slate-600",
                ].join(" ")}
              >
                <span
                  className={`size-2 rounded-full ${STATUS_STYLE[s].dot}`}
                />
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
