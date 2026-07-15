import type { ReactNode } from "react";

export interface PillOption<T extends string> {
  value: T;
  label: ReactNode; // plain text or an icon + text
  title?: string;
  ariaLabel?: string;
}

interface Props<T extends string> {
  options: PillOption<T>[];
  // The selected value, or null to hide the pill (no active segment — e.g. an
  // item on a horizon outside the picker).
  value: T | null;
  onChange: (value: T) => void;
  // Dim + disable the whole control (also hides the pill).
  disabled?: boolean;
  // Text / padding scale: "xs" (default, the compact selectors) or "sm".
  size?: "xs" | "sm";
  className?: string;
}

// A segmented selector whose selection is a single white pill that *slides*
// between equal-width segments (a `transform`, not a per-button background swap).
// Shared by the board's List/Kanban toggle, the detail-page HorizonPicker, and the
// Wiki sort selector, so the motion stays identical everywhere.
//
// The pill is one cell wide and steps by 100% of its own width per segment, which
// works because the segments are equal grid columns with no gap. `value === null`
// (or a value not in `options`) leaves the pill hidden.
export function SlidingPillSelector<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  size = "xs",
  className,
}: Props<T>) {
  const activeIndex =
    value === null ? -1 : options.findIndex((o) => o.value === value);
  const showPill = activeIndex >= 0 && !disabled;
  const pad = size === "sm" ? "px-3 py-1" : "px-2 py-0.5";
  return (
    <div
      className={[
        "relative grid rounded-lg bg-slate-100 p-0.5",
        size === "sm" ? "text-sm" : "text-xs",
        disabled ? "opacity-50" : "",
        className ?? "",
      ].join(" ")}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
      }}
    >
      {showPill && (
        <span
          aria-hidden
          className="absolute inset-y-0.5 left-0.5 rounded-md bg-white shadow transition-transform duration-200 ease-out"
          style={{
            width: `calc((100% - 0.25rem) / ${options.length})`,
            transform: `translateX(${activeIndex * 100}%)`,
          }}
        />
      )}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.value)}
          title={o.title}
          aria-label={o.ariaLabel}
          className={[
            "relative z-10 flex items-center justify-center gap-1 rounded-md font-medium transition-colors duration-150",
            pad,
            !disabled && o.value === value
              ? "text-slate-700"
              : "text-slate-500",
            disabled ? "cursor-not-allowed" : "cursor-pointer",
          ].join(" ")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
