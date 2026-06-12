import { X } from "lucide-react";
import { formatCombo, isMacPlatform, SHORTCUTS } from "../lib/shortcuts";
import { Tooltip } from "./Tooltip";

interface Props {
  onClose: () => void;
}

// The keyboard-shortcut cheat sheet (⌘? / Ctrl+?). A centered modal listing
// every binding from the shared registry, grouped by section, so it can never
// drift from the keys the hook actually binds. Dismissed by Escape (handled by
// App's global back), a backdrop click, or the close button.
export function ShortcutHelp({ onClose }: Props) {
  const isMac = isMacPlatform();

  // Preserve the registry's order while bucketing by section.
  const groups: { name: string; items: typeof SHORTCUTS }[] = [];
  for (const def of SHORTCUTS) {
    let g = groups.find((x) => x.name === def.group);
    if (!g) {
      g = { name: def.group, items: [] };
      groups.push(g);
    }
    g.items.push(def);
  }

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 grid place-items-center bg-slate-900/30 p-6"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="animate-pop-in flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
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

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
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
                      <span className="text-sm text-slate-600">
                        {def.label}
                      </span>
                      <kbd className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-500">
                        {formatCombo(def.combo, isMac)}
                      </kbd>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
