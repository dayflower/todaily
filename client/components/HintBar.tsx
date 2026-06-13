import { isMac } from "../lib/platform";
import {
  formatCombo,
  type HintRegion,
  hintBarShortcuts,
  shortcutCombos,
} from "../lib/shortcuts";

interface Props {
  /**
   * The focused cursor region whose keys to show, or `null` on a full-page
   * route / the composer (then only the global single keys — Tab / `?` — show).
   */
  region: HintRegion | null;
}

// The context hint bar (PLAN-KEYBOARD §5.2): a one-line footer of the pressable
// single keys for the focused pane, built from the shared `SHORTCUTS` registry
// (so it never drifts) and filtered to the active region. A lightweight always-
// on companion to the full `?` cheat sheet; toggled off via Settings. Layout
// stays a single non-wrapping row that truncates rather than growing the footer.
export function HintBar({ region }: Props) {
  const defs = hintBarShortcuts(region);
  if (defs.length === 0) return null;
  return (
    <footer className="flex shrink-0 items-center gap-3 overflow-hidden border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500">
      {defs.map((def) => (
        <span key={def.id} className="flex shrink-0 items-center gap-1">
          <span className="flex items-center gap-0.5">
            {shortcutCombos(def).map((combo, i) => (
              <kbd
                // The combos are a fixed per-binding list, so the index is a
                // stable key.
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed list
                key={i}
                className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[11px] leading-none text-slate-500"
              >
                {formatCombo(combo, isMac)}
              </kbd>
            ))}
          </span>
          <span className="text-slate-500">{def.label}</span>
        </span>
      ))}
    </footer>
  );
}
