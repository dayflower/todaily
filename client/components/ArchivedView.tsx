import { RotateCcw } from "lucide-react";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import { ageLabel, formatDate } from "../lib/visuals";
import type { ArchivedRef } from "../store/types";
import { Tooltip } from "./Tooltip";

interface Props {
  refs: ArchivedRef[]; // already ordered newest-archived first
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// Read-only list of archived items, sourced from the `archived.md` index
// Archived items no longer live in `items`, so only
// the index's minimal info is shown — `archivedAt` + `title` + a link to the
// (read-only) detail. Frozen status / size / tags are intentionally NOT listed
// (memo §3 decision 1); open the item to see them. Restore is the one mutation.
export function ArchivedView({ refs, onOpen, onRestore }: Props) {
  const dayAnchor = useDayAnchor();
  if (refs.length === 0) {
    return (
      <p className="py-12 text-center text-slate-400">No archived items</p>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <div className="space-y-0.5">
        {refs.map((ref) => (
          <div
            key={ref.id}
            className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50"
          >
            <button
              type="button"
              onClick={() => onOpen(ref.id)}
              className="flex-1 cursor-pointer truncate text-left text-slate-500 hover:text-slate-700 hover:underline"
            >
              {ref.title}
            </button>

            {/* archived age (full date on hover) */}
            <span
              className="w-20 shrink-0 text-right text-xs text-slate-400"
              title={formatDate(ref.archivedAt)}
            >
              {ageLabel(ref.archivedAt, dayAnchor ?? undefined)}
            </span>

            {/* restore — the one available mutation */}
            <Tooltip label="Restore to the board (Someday)">
              <button
                type="button"
                onClick={() => onRestore(ref.id)}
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
