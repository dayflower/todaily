import { X } from "lucide-react";
import { useRef } from "react";
import {
  formatCombo,
  isMacPlatform,
  SHORTCUTS,
  type ShortcutDef,
  shortcutCombos,
} from "../lib/shortcuts";
import { useFocusTrap } from "../lib/useFocusTrap";
import { Tooltip } from "./Tooltip";

interface Props {
  onClose: () => void;
}

// Bucket bindings into sections by `group`, preserving the registry's order.
function groupBy(
  defs: ShortcutDef[],
): { name: string; items: ShortcutDef[] }[] {
  const groups: { name: string; items: ShortcutDef[] }[] = [];
  for (const def of defs) {
    let g = groups.find((x) => x.name === def.group);
    if (!g) {
      g = { name: def.group, items: [] };
      groups.push(g);
    }
    g.items.push(def);
  }
  return groups;
}

// The keyboard-shortcut cheat sheet (⌘? / Ctrl+? / bare ?). A centered modal
// listing every binding from the shared registry, split into "Global (⌘)" and
// "Task item / cursor (single key)" by layer (PLAN-KEYBOARD §5.7) and grouped by
// section within each, so it can never drift from the keys the app binds.
// Dismissed by Escape (App's global back), a backdrop click, or the close
// button. Tab is trapped within (§5.4); focus returns to the opener on close.
export function ShortcutHelp({ onClose }: Props) {
  const isMac = isMacPlatform();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);

  const layer1 = groupBy(SHORTCUTS.filter((d) => (d.layer ?? 1) === 1));
  const layer2 = groupBy(SHORTCUTS.filter((d) => d.layer === 2));

  const renderGroups = (groups: { name: string; items: ShortcutDef[] }[]) => (
    <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
      {groups.map((group) => (
        <section key={group.name}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            {group.name}
          </h3>
          <ul className="space-y-1.5">
            {group.items.map((def) => (
              <li
                key={def.id}
                className="flex items-baseline justify-between gap-3"
              >
                <span className="text-sm text-slate-600">{def.label}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {shortcutCombos(def).map((combo, i) => (
                    <kbd
                      // The combos are a fixed per-binding list, so the index is
                      // a stable key here.
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed list
                      key={i}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-500"
                    >
                      {formatCombo(combo, isMac)}
                    </kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 grid place-items-center bg-slate-900/30 p-6"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-pop-in flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-800">
            Keyboard shortcuts
          </h2>
          <Tooltip label="Close (Esc)">
            <button
              type="button"
              onClick={onClose}
              className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X size={18} />
            </button>
          </Tooltip>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4">
          <div>
            <h3 className="mb-3 text-sm font-semibold text-slate-700">
              Global{" "}
              <span className="font-normal text-slate-400">
                (with {isMac ? "⌘" : "Ctrl"})
              </span>
            </h3>
            {renderGroups(layer1)}
          </div>
          <div className="border-t border-slate-100 pt-5">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">
              Task item / cursor{" "}
              <span className="font-normal text-slate-400">(single key)</span>
            </h3>
            <p className="mb-3 text-xs text-slate-400">
              Fire on the focused pane's cursor when you're not typing in a
              field. Tab cycles panes.
            </p>
            {renderGroups(layer2)}
          </div>
        </div>
      </div>
    </div>
  );
}
