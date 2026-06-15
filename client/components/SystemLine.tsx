import type { ItemSystemEntry } from "../domain/types";
import { TimeGutter } from "./TimeGutter";

// A read-only system milestone line in the Comments pane (item / meeting / wiki
// detail). The per-entity twin of the Timeline pane's system line — same italic
// gray styling and gray block (SPEC#timeline) — but never clickable: the entity's
// `logs[]` is a human-readable history, and a system entry's `link` is lossy
// across reloads (SPEC#persistence). Not a keyboard cursor stop (the comment
// subset drives navigation), so it carries no cursor attribute.

interface SystemLineProps {
  entry: ItemSystemEntry;
  /** Hide the timestamp when this line shares its minute with the one above. */
  showTime: boolean;
  /** Drop the inter-row gap when the next line is also a system entry, so a run
   *  of milestones reads as one continuous gray block (mirrors TimelinePane). */
  mergeDown: boolean;
}

export function SystemLine({ entry, showTime, mergeDown }: SystemLineProps) {
  return (
    <li
      className={`flex items-baseline gap-2 rounded-sm bg-slate-100/70 px-2 py-1.25 text-sm ${
        mergeDown ? "mb-0" : ""
      }`}
    >
      <TimeGutter at={entry.createdAt} show={showTime} />
      <span className="min-w-0 truncate text-slate-500 italic">
        {entry.message}
      </span>
    </li>
  );
}
