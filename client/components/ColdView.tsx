import { RotateCcw } from "lucide-react";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import type { TaskItem } from "../domain/types";
import { ageLabel, formatDate } from "../lib/visuals";
import { Tooltip } from "./Tooltip";

interface Props {
  items: TaskItem[]; // active items with horizon === "cold", newest-updated first
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// The Cold view (SPEC#status-and-horizon) — a full-screen, restore-only list,
// mirroring ArchivedView. Cold is an ordinary active horizon, but its view is a
// deliberate "out of sight" stash: status / size / tags are not surfaced here
// (open the item to see them), and the one in-list action is Restore, which
// moves the item back to the visible board (Someday). Unlike ArchivedView this
// reads live `items` (cold items are not evicted), so it shows `updatedAt` age.
export function ColdView({ items, onOpen, onRestore }: Props) {
  const dayAnchor = useDayAnchor();
  if (items.length === 0) {
    return <p className="py-12 text-center text-slate-400">No cold items</p>;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <div className="space-y-0.5">
        {items.map((it) => (
          <div
            key={it.id}
            className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50"
          >
            <button
              type="button"
              onClick={() => onOpen(it.id)}
              className="flex-1 cursor-pointer truncate text-left text-slate-500 hover:text-slate-700 hover:underline"
            >
              {it.title}
            </button>

            {/* last-updated age (full date on hover) */}
            <span
              className="w-20 shrink-0 text-right text-xs text-slate-400"
              title={formatDate(it.updatedAt)}
            >
              {ageLabel(it.updatedAt, dayAnchor ?? undefined)}
            </span>

            {/* restore — the one available action */}
            <Tooltip label="Restore to the board (Someday)">
              <button
                type="button"
                onClick={() => onRestore(it.id)}
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 opacity-0 hover:text-slate-700 group-hover:opacity-100"
              >
                <RotateCcw size={14} /> Restore
              </button>
            </Tooltip>
          </div>
        ))}
      </div>
    </div>
  );
}
