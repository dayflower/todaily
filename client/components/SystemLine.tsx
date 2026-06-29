import { Trash2 } from "lucide-react";
import { useConfirm } from "../contexts/ConfirmContext";
import type { ItemSystemEntry } from "../domain/types";
import { TimeGutter } from "./TimeGutter";
import { Tooltip } from "./Tooltip";

// A system milestone line (item milestones + dailyTask completions), shared by the
// Timeline pane and the per-entity Comments pane. Same italic styling and merged
// block (SPEC#timeline) across both, tinted to each host's palette: the accent
// (primary) in the themed Timeline pane, gray in the slate Comments pane.
//
// `variant` picks the palette and the keyboard cursor attribute the host's region
// queries (`data-log-cursor-id` for the Timeline, `data-comment-cursor-id` for a
// Comments pane). A system entry holds the cursor and is deletable (`onRemove`,
// hover-revealed; immutable only as to *editing*, SPEC#timeline) in both, but it
// links to its subject only on the Timeline — an entity's `logs[]` is a
// human-readable history and a system entry's `link` is lossy across reloads
// (SPEC#persistence), so the Comments variant omits the navigation handlers and
// renders the message as plain text.

interface SystemLineProps {
  entry: ItemSystemEntry;
  /** Hide the timestamp when this line shares its minute with the one above. */
  showTime: boolean;
  /** Drop the inter-row gap when the next line is also a system entry, so a run
   *  of milestones reads as one continuous tinted block. */
  mergeDown: boolean;
  /** Host palette + cursor attribute (default the primary-tinted Timeline). */
  variant?: "timeline" | "comments";
  /** Current cursor id, for highlighting this line when selected. */
  cursorId?: string | null;
  /** Move the cursor to this entry (also marks the line as a cursor stop). */
  onCursorTo?: (id: string) => void;
  /** Delete this milestone (hover-revealed trash, confirmed). Omit → no delete. */
  onRemove?: () => void;
  /** Read-only surface (archived item detail) — hides the delete action. */
  readOnly?: boolean;
  // Timeline-only navigation (the Comments variant omits all of these):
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
  variant = "timeline",
  cursorId,
  onCursorTo,
  onRemove,
  readOnly = false,
  onOpenItem,
  onOpenDailyTask,
  onOpenWiki,
}: SystemLineProps) {
  const confirm = useConfirm();
  const isCursor = entry.id === cursorId;
  const link = entry.link;
  // The message becomes a navigation button only on the Timeline, where a live
  // `link` and its open-handlers are supplied; the Comments variant has neither.
  const onClick =
    variant !== "timeline" || !link
      ? undefined
      : link.kind === "daily-task"
        ? () => onOpenDailyTask?.(link.id)
        : link.kind === "wiki"
          ? () => onOpenWiki?.(link.id)
          : () => onOpenItem?.(link.id);

  const cursorAttr =
    variant === "timeline" ? "data-log-cursor-id" : "data-comment-cursor-id";
  const ring = isCursor ? "ring-1 ring-primary-300" : "";
  const base =
    variant === "timeline"
      ? `text-sm ${isCursor ? `bg-primary-50/60 ${ring}` : "bg-primary-100/50 hover:bg-primary-100"}`
      : `rounded-sm text-sm ${isCursor ? `bg-primary-50/60 ${ring}` : "bg-slate-100/70"}`;

  return (
    <li
      {...{ [cursorAttr]: onCursorTo ? entry.id : undefined }}
      // Clicking the line (its padding, not the link button, which navigates)
      // moves the cursor here.
      onClick={onCursorTo ? () => onCursorTo(entry.id) : undefined}
      className={`group flex items-baseline gap-2 px-2 py-1.25 ${base} ${
        mergeDown ? "mb-0" : ""
      }`}
    >
      <TimeGutter at={entry.createdAt} show={showTime} />
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="min-w-0 flex-1 cursor-pointer truncate text-left text-slate-500 italic hover:text-slate-700 hover:underline"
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
        <span className="min-w-0 flex-1 truncate text-slate-500 italic">
          {entry.message}
        </span>
      )}
      {onRemove && !readOnly && (
        <span
          className={`shrink-0 self-center transition-opacity ${
            isCursor ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <Tooltip label="Delete entry">
            <button
              type="button"
              onClick={(e) => {
                // Don't let the click bubble to the row's cursor-move handler.
                e.stopPropagation();
                confirm({ title: "Delete this entry?", tone: "danger" }).then(
                  (ok) => ok && onRemove(),
                );
              }}
              className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-600"
            >
              <Trash2 size={12} />
            </button>
          </Tooltip>
        </span>
      )}
    </li>
  );
}
