import type { LucideIcon } from "lucide-react";
import { Tooltip } from "./Tooltip";

// The color pair for each tone: `on` when pressed, `off` otherwise. `plain` is
// for one-shot actions with no active state (same color either way).
type Tone = "primary" | "emerald" | "outline" | "plain";
type Size = "sm" | "md";

const TONE_ON: Record<Tone, string> = {
  primary: "bg-primary-600 text-white",
  emerald: "bg-emerald-100 text-emerald-700",
  outline: "border-primary-600 bg-white text-primary-700",
  plain: "text-slate-400 hover:bg-slate-100",
};
const TONE_OFF: Record<Tone, string> = {
  primary: "text-slate-400 hover:bg-slate-100",
  emerald: "text-slate-400 hover:bg-slate-100",
  outline: "border-transparent text-slate-500 hover:bg-slate-100",
  plain: "text-slate-400 hover:bg-slate-100",
};

interface Props {
  icon: LucideIcon;
  /** Tooltip text (may carry a key hint, e.g. "Archived · ⌘⇧A"). */
  label: string;
  /** Explicit aria-label when it should differ from `label` (omits the hint). */
  ariaLabel?: string;
  onClick: () => void;
  tone: Tone;
  /** Active state — sets aria-pressed and the `on` color. Omit for one-shots. */
  pressed?: boolean;
  /** size-8 / icon-16 (md, default) or size-6 / icon-14 (sm, in Detail). */
  size?: Size;
}

// A square icon button with a tooltip and a pressed/idle color pair — the shared
// board / detail toolbar toggle (SPEC#timeline). Used both for stateful toggles
// (Cold, Archived, Hide finished, …) and one-shot actions (sort to bottom/top).
export function IconToggleButton({
  icon: Icon,
  label,
  ariaLabel,
  onClick,
  tone,
  pressed,
  size = "md",
}: Props) {
  const base =
    size === "sm"
      ? "grid size-6 place-items-center rounded transition-colors duration-150 hover:text-slate-600 active:scale-95"
      : "grid size-8 place-items-center rounded-lg transition-colors duration-150 active:scale-95";
  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-pressed={pressed}
        className={[
          base,
          tone === "outline" ? "border" : "",
          pressed ? TONE_ON[tone] : TONE_OFF[tone],
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <Icon size={size === "sm" ? 14 : 16} />
      </button>
    </Tooltip>
  );
}
