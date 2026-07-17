import { Flag, type LucideIcon, Zap } from "lucide-react";
import type { TodoItem } from "../domain/types";
import { Tooltip } from "./Tooltip";

interface Props {
  on: boolean;
  onToggle: () => void;
  icon: LucideIcon;
  /** Tailwind text-color class for the lit state (e.g. "text-amber-500"). */
  onClass: string;
  label: string;
  size?: number;
  // List/board rows keep the off state out of sight to stay compact, revealing
  // it as a faint grey only on row hover (the parent must be a `group`). The off
  // icon still reserves its width — toggled by `opacity` alone — so revealing it
  // never shifts the surrounding meta. Detail surfaces leave this off, showing a
  // faint grey toggle at all times.
  revealOnHover?: boolean;
  // Archived / read-only surfaces render a static icon (no button, no toggle) —
  // lit in `onClass` when set, a faint slate otherwise.
  readOnly?: boolean;
}

// A two-state matrix indicator (urgency / importance), mirroring StarButton: a
// filled, coloured icon when on; a muted, toggleable icon when off (SPEC#model).
export function MatrixToggle({
  on,
  onToggle,
  icon: Icon,
  onClass,
  label,
  size = 16,
  revealOnHover = false,
  readOnly = false,
}: Props) {
  if (readOnly) {
    return (
      <Icon
        size={size}
        className={on ? onClass : "text-slate-200"}
        fill={on ? "currentColor" : "none"}
      />
    );
  }
  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={[
          "shrink-0 cursor-pointer leading-none transition-[color,opacity] duration-150 active:scale-90",
          on
            ? onClass
            : revealOnHover
              ? "text-slate-300 opacity-0 group-hover:opacity-100"
              : "text-slate-300 hover:text-slate-400",
        ].join(" ")}
      >
        <Icon size={size} fill={on ? "currentColor" : "none"} />
      </button>
    </Tooltip>
  );
}

interface PairProps {
  item: TodoItem;
  onToggleImportant: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  size?: number;
  revealOnHover?: boolean;
}

// The importance + urgency pair, in a fixed reading order (important → urgent).
// Importance is a lime flag, urgency an amber bolt; both share the hover-reveal
// behaviour so a row only shows the axes the user actually set.
export function MatrixToggles({
  item,
  onToggleImportant,
  onToggleUrgent,
  size,
  revealOnHover,
}: PairProps) {
  return (
    <>
      <MatrixToggle
        on={item.important}
        onToggle={() => onToggleImportant(item.id)}
        icon={Flag}
        onClass="text-lime-500"
        label={item.important ? "Important — click to clear" : "Mark important"}
        size={size}
        revealOnHover={revealOnHover}
      />
      <MatrixToggle
        on={item.urgent}
        onToggle={() => onToggleUrgent(item.id)}
        icon={Zap}
        onClass="text-amber-500"
        label={item.urgent ? "Urgent — click to clear" : "Mark urgent"}
        size={size}
        revealOnHover={revealOnHover}
      />
    </>
  );
}
