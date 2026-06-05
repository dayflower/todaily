import { useEffect, useRef, useState } from "react";

export interface PillOption {
  value: string;
  label: string;
  dot?: string;
}

interface Props {
  current: string;
  options: PillOption[];
  onSelect: (value: string) => void;
  /** Tailwind classes for the closed pill button (background/text color). */
  buttonClass: string;
  /** Fixed width so pills line up regardless of label length. */
  widthClass?: string;
  align?: "left" | "right";
  /** Render the trigger as a bare colored dot (from the current option's
   * `dot`) instead of a labeled pill — for space-constrained rows. */
  dotOnly?: boolean;
}

// A small click-to-open picker rendered as a pill. Used for both status and
// horizon so they share look and behavior.
export function MenuPill({
  current,
  options,
  onSelect,
  buttonClass,
  widthClass = "",
  align = "left",
  dotOnly = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const currentOption = options.find((o) => o.value === current);
  const currentLabel = currentOption?.label ?? current;

  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      {dotOnly ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={currentLabel}
          title={currentLabel}
          className="grid size-5 cursor-pointer place-items-center"
        >
          <span
            className={`size-2.5 rounded-full ${currentOption?.dot ?? "bg-slate-300"}`}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={`block cursor-pointer rounded px-2 py-0.5 text-center text-xs font-medium ${widthClass} ${buttonClass}`}
        >
          {currentLabel}
        </button>
      )}

      {open && (
        <div
          className={[
            "absolute top-full z-20 mt-1 w-28 rounded-lg border border-slate-200 bg-white py-1 shadow-lg",
            align === "right" ? "right-0" : "left-0",
          ].join(" ")}
        >
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                onSelect(o.value);
                setOpen(false);
              }}
              className={[
                "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50",
                o.value === current
                  ? "font-semibold text-slate-800"
                  : "text-slate-600",
              ].join(" ")}
            >
              {o.dot && <span className={`size-2 rounded-full ${o.dot}`} />}
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
