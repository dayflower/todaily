import { ChevronDown, Filter } from "lucide-react";
import { STATUS_LABEL, STATUS_ORDER, type Status } from "../domain/types";
import { STATUS_STYLE } from "../lib/visuals";
import { AnchoredMenu, MenuItemButton } from "./AnchoredMenu";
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
// The "All" row clears the filter; each status narrows the board to it.
export function StatusFilterMenu({ value, onChange }: Props) {
  const menu = useAnchoredMenu("left");
  const { setOpen, triggerRef } = menu;
  const active = value !== null;

  const choose = (s: Status | null) => {
    onChange(s);
    setOpen(false);
  };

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

      <AnchoredMenu menu={menu} widthClass="w-36">
        <MenuItemButton onClick={() => choose(null)} current={value === null}>
          <Filter size={14} className="opacity-60" />
          All statuses
        </MenuItemButton>
        {STATUS_ORDER.map((s) => (
          <MenuItemButton
            key={s}
            onClick={() => choose(s)}
            current={value === s}
          >
            <span className={`size-2 rounded-full ${STATUS_STYLE[s].dot}`} />
            {STATUS_LABEL[s]}
          </MenuItemButton>
        ))}
      </AnchoredMenu>
    </div>
  );
}
