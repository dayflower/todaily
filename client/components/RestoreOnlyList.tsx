import { RotateCcw } from "lucide-react";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import { ageLabel, formatDate } from "../lib/visuals";
import { Tooltip } from "./Tooltip";

export interface RestoreRow {
  id: string;
  title: string;
  at: string; // timestamp shown as age (full date on hover)
}

interface Props {
  rows: RestoreRow[]; // already ordered newest-first
  emptyLabel: string;
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// Shared full-screen, restore-only list used by the Cold and Archived views
// (SPEC#status-and-horizon). Both are deliberate "out of sight" stashes: status /
// size / tags are not surfaced here (open the item to see them), and the one
// in-list action is Restore, which moves the item back to the visible board
// (Someday). The two views differ only in their source and the timestamp shown.
export function RestoreOnlyList({
  rows,
  emptyLabel,
  onOpen,
  onRestore,
}: Props) {
  const dayAnchor = useDayAnchor();
  if (rows.length === 0) {
    return <p className="py-12 text-center text-slate-400">{emptyLabel}</p>;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <div className="space-y-0.5">
        {rows.map((row) => (
          <div
            key={row.id}
            className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50"
          >
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="flex-1 cursor-pointer truncate text-left text-slate-500 hover:text-slate-700 hover:underline"
            >
              {row.title}
            </button>

            {/* age (full date on hover) */}
            <span
              className="w-20 shrink-0 text-right text-xs text-slate-400"
              title={formatDate(row.at)}
            >
              {ageLabel(row.at, dayAnchor ?? undefined)}
            </span>

            {/* restore — the one available action */}
            <Tooltip label="Restore to the board (Someday)">
              <button
                type="button"
                onClick={() => onRestore(row.id)}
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
