import { Search } from "lucide-react";
import type { ReactNode } from "react";

// A small pressable sort/modifier chip used in the Wiki index and Tags index
// header toggle groups. Shared so the two index pages stay visually in sync.
export function SortButton({
  active,
  onClick,
  label,
  title,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  // Defaults to "Sort by <label>"; overridden by the star-on-top toggle, which is
  // a modifier rather than a sort mode.
  title?: string;
  // Extra classes for a standalone button (e.g. its own border) vs. one sitting
  // inside a shared toggle group.
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title ?? `Sort by ${label.toLowerCase()}`}
      className={[
        // `transition-colors` so the selection highlight fades in/out, matching
        // the board's horizon selector.
        "flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors duration-150",
        active
          ? "bg-primary-100 text-primary-700"
          : "text-slate-500 hover:bg-slate-100",
        className ?? "",
      ].join(" ")}
    >
      {children}
      {label}
    </button>
  );
}

// The filter box (a bordered search field) atop the Wiki / Tags index lists.
// Auto-focused so switching to the view lands the cursor here.
export function FilterInput({
  value,
  onChange,
  placeholder,
  spellCheck,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  spellCheck: boolean;
}) {
  return (
    <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 focus-within:border-primary-300">
      <Search size={15} className="shrink-0 text-slate-400" />
      <input
        // biome-ignore lint/a11y/noAutofocus: switching to this view should land the cursor in the filter
        autoFocus
        spellCheck={spellCheck}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 text-sm focus:outline-none"
      />
    </div>
  );
}
