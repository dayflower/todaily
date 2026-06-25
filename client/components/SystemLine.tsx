import type { ItemSystemEntry } from "../domain/types";
import { TimeGutter } from "./TimeGutter";

// A system milestone line (item milestones + dailyTask completions), shared by the
// Timeline pane and the per-entity Comments pane. Same italic styling and merged
// block (SPEC#timeline) across both, tinted to each host's palette: orange in the
// amber Timeline pane, gray in the slate Comments pane.
//
// Two modes, selected by whether timeline handlers are supplied:
//   - Comment mode (CommentList): read-only, never clickable, no cursor stop.
//     The entity's `logs[]` is a human-readable history and a system entry's
//     `link` is lossy across reloads (SPEC#persistence), so it carries neither a
//     navigation button nor a `data-log-cursor-id`.
//   - Timeline mode (TimelinePane): clicking the line moves the timeline cursor
//     (`onCursorTo`); the message becomes a button that navigates via
//     `entry.link.kind` to the item / dailyTask / wiki page (a null link is not
//     clickable — its subject is gone).

interface SystemLineProps {
  entry: ItemSystemEntry;
  /** Hide the timestamp when this line shares its minute with the one above. */
  showTime: boolean;
  /** Drop the inter-row gap when the next line is also a system entry, so a run
   *  of milestones reads as one continuous tinted block. */
  mergeDown: boolean;
  // Timeline mode (CommentList omits all of these):
  /** Current timeline cursor id, for highlighting this line when selected. */
  cursorId?: string | null;
  /** Move the timeline cursor to this entry (also marks the line as a cursor stop). */
  onCursorTo?: (id: string) => void;
  /** Open a linked item's detail page. */
  onOpenItem?: (id: string) => void;
  /** Open a linked daily task's notes page. */
  onOpenDailyTask?: (id: string) => void;
  /** Open a linked wiki page by name. */
  onOpenWiki?: (name: string) => void;
}

export function SystemLine({
  entry,
  showTime,
  mergeDown,
  cursorId,
  onCursorTo,
  onOpenItem,
  onOpenDailyTask,
  onOpenWiki,
}: SystemLineProps) {
  const interactive = !!onCursorTo;
  const link = entry.link;
  const onClick =
    !interactive || !link
      ? undefined
      : link.kind === "daily-task"
        ? () => onOpenDailyTask?.(link.id)
        : link.kind === "wiki"
          ? () => onOpenWiki?.(link.id)
          : () => onOpenItem?.(link.id);

  return (
    <li
      data-log-cursor-id={interactive ? entry.id : undefined}
      // Clicking the line (its padding, not the link button, which navigates)
      // moves the timeline cursor here.
      onClick={onCursorTo ? () => onCursorTo(entry.id) : undefined}
      className={
        interactive
          ? `flex items-baseline gap-2 px-2 py-1.25 text-sm ${
              entry.id === cursorId
                ? "bg-primary-50/60 ring-1 ring-primary-300"
                : "bg-orange-50 hover:bg-orange-100"
            } ${mergeDown ? "mb-0" : ""}`
          : `flex items-baseline gap-2 rounded-sm bg-slate-100/70 px-2 py-1.25 text-sm ${
              mergeDown ? "mb-0" : ""
            }`
      }
    >
      <TimeGutter at={entry.createdAt} show={showTime} />
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="min-w-0 cursor-pointer truncate text-left text-slate-500 italic hover:text-slate-700 hover:underline"
          title={
            link?.kind === "daily-task"
              ? "Open dailyTask"
              : link?.kind === "wiki"
                ? "Open wiki page"
                : "Open item"
          }
        >
          {entry.message}
        </button>
      ) : (
        <span className="min-w-0 truncate text-slate-500 italic">
          {entry.message}
        </span>
      )}
    </li>
  );
}
