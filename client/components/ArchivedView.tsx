import { RotateCcw, Star } from "lucide-react";
import { type Item, STATUS_LABEL } from "../mock/types";
import {
  ageLabel,
  formatDate,
  SIZE_LABEL,
  STATUS_STYLE,
} from "../mock/visuals";
import { TagChips } from "./TagChips";

interface Props {
  items: Item[]; // already ordered newest-archived first
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// Read-only list of archived items. No inline editing, no pills, no drag —
// the only mutation offered is Restore. Rows are ordered by `archivedAt`
// (newest first) by the caller. See SPEC §5.9.
export function ArchivedView({ items, onOpen, onRestore }: Props) {
  if (items.length === 0) {
    return (
      <p className="py-12 text-center text-slate-400">No archived items</p>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <div className="space-y-0.5">
        {items.map((item) => (
          <div
            key={item.id}
            className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50"
          >
            {/* static star — importance is preserved but not editable here */}
            <span
              className={[
                "shrink-0 leading-none",
                item.starred ? "text-amber-400" : "text-slate-200",
              ].join(" ")}
            >
              <Star size={16} fill={item.starred ? "currentColor" : "none"} />
            </span>

            {/* frozen status chip (read-only) */}
            <span
              className={[
                "w-20 shrink-0 rounded px-2 py-0.5 text-center text-xs font-medium",
                STATUS_STYLE[item.status].chip,
              ].join(" ")}
            >
              {STATUS_LABEL[item.status]}
            </span>

            <span className="flex-1 truncate text-slate-500">{item.title}</span>

            <div className="flex items-center gap-2 text-xs text-slate-400">
              <TagChips tags={item.tags} />
              {/* size as a static, non-editable pill (matches SizePill's look) */}
              <span className="w-10 rounded bg-slate-100 px-2 py-0.5 text-center text-xs font-medium text-slate-500">
                {item.size ? SIZE_LABEL[item.size] : "—"}
              </span>
              {/* archived age doubles as the link to the (read-only) detail */}
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                title={
                  item.archivedAt ? formatDate(item.archivedAt) : undefined
                }
                className="w-20 cursor-pointer rounded text-right hover:text-slate-600 hover:underline"
              >
                {item.archivedAt ? ageLabel(item.archivedAt) : "—"}
              </button>
            </div>

            {/* restore — the one available mutation */}
            <button
              type="button"
              onClick={() => onRestore(item.id)}
              title="Restore to Inbox / Today"
              className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 opacity-0 hover:text-slate-700 group-hover:opacity-100"
            >
              <RotateCcw size={14} /> Restore
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
