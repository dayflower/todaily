import { Fragment } from "react";
import type { CommentOps } from "../domain/comments";
import type { EntryLog } from "../domain/types";
import { localDayKey } from "../domain/util";
import { formatDayLabel, formatTime } from "../lib/visuals";
import { SystemLine } from "./SystemLine";
import { ThreadLine } from "./ThreadLine";

// The Comments-pane thread body, shared by the item-detail / dailyTask / wiki
// pages (they differ only in their entity and composer, not in how the log
// renders). A fixed time gutter with user comments and read-only system
// milestones interleaved (SPEC#timeline). Repeated minutes collapse their
// timestamp; a Slack-style separator marks each calendar-day boundary so a
// thread spanning many days stays legible (the Timeline pane needs no such
// separator — it is scoped to a single local day).

interface CommentListProps {
  logs: EntryLog[];
  commentOps: CommentOps;
  /** Read-only surface (archived item detail) — hides every editing action. */
  readOnly?: boolean;
  /** The keyboard cursor id (a comment OR a reply); rings whichever it targets. */
  commentCursorId?: string | null;
  /** Clicking a line moves the keyboard cursor onto it (comment OR reply). */
  onCommentCursorTo?: (id: string) => void;
  /** The `e`-key edit target (a comment OR a reply); opens that line's editor. */
  commentEditingId?: string | null;
  onCommentEditingDone?: () => void;
  /** The `r`-key reply target (a top-level comment id); opens its composer. */
  commentReplyingId?: string | null;
  onCommentReplyingDone?: () => void;
}

export function CommentList({
  logs,
  commentOps,
  readOnly = false,
  commentCursorId = null,
  onCommentCursorTo,
  commentEditingId = null,
  onCommentEditingDone,
  commentReplyingId = null,
  onCommentReplyingDone,
}: CommentListProps) {
  if (logs.length === 0) {
    return (
      <div className="grid h-full place-items-center text-slate-400">
        <p className="text-sm">No comments yet.</p>
      </div>
    );
  }
  // Bottom-aligned (Slack-style): a short thread sits just above the composer;
  // once it overflows the region it scrolls normally.
  return (
    <ul className="flex min-h-full flex-col justify-end space-y-0.5">
      {logs.map((entry, i) => {
        const prev = i > 0 ? logs[i - 1] : null;
        // A new calendar day (also the very first entry) gets a date separator
        // that anchors everything below it.
        const dayChanged =
          !prev ||
          localDayKey(new Date(entry.createdAt)) !==
            localDayKey(new Date(prev.createdAt));
        // Collapse the time gutter when this entry shares its minute with the
        // one above — but never across a day boundary (the time stands alone
        // under a fresh separator).
        const showTime =
          dayChanged ||
          formatTime(entry.createdAt) !== formatTime(prev.createdAt);
        const separator = dayChanged ? (
          <li
            key={`day-${entry.id}`}
            className="flex select-none items-center gap-2 px-2 pt-2 pb-1 text-slate-400 text-xs"
          >
            <span className="h-px flex-1 bg-slate-200" />
            <span className="font-medium">
              {formatDayLabel(entry.createdAt)}
            </span>
            <span className="h-px flex-1 bg-slate-200" />
          </li>
        ) : null;
        const line =
          entry.kind === "system" ? (
            <SystemLine
              key={entry.id}
              entry={entry}
              variant="comments"
              showTime={showTime}
              // Merge into the next system line's gray block only within the
              // same day — a day separator below must break the run.
              mergeDown={
                logs[i + 1]?.kind === "system" &&
                localDayKey(new Date(logs[i + 1].createdAt)) ===
                  localDayKey(new Date(entry.createdAt))
              }
              cursorId={commentCursorId}
              onCursorTo={onCommentCursorTo}
              readOnly={readOnly}
              onRemove={() => commentOps.onRemoveComment(entry.id)}
            />
          ) : (
            <ThreadLine
              key={entry.id}
              entry={entry}
              noun="comment"
              cursorAttr="data-comment-cursor-id"
              showTime={showTime}
              readOnly={readOnly}
              cursorId={commentCursorId}
              onCursorTo={onCommentCursorTo}
              editingId={commentEditingId}
              onEditingDone={onCommentEditingDone}
              replyingId={commentReplyingId}
              onReplyingDone={onCommentReplyingDone}
              onEdit={(body) => commentOps.onEditComment(entry.id, body)}
              onRemove={() => commentOps.onRemoveComment(entry.id)}
              onSetImportant={(important) =>
                commentOps.onSetCommentImportant(entry.id, important)
              }
              onSetReplyImportant={(replyId, important) =>
                commentOps.onSetCommentReplyImportant(
                  entry.id,
                  replyId,
                  important,
                )
              }
              onAddReply={(body) =>
                commentOps.onAddCommentReply(entry.id, body)
              }
              onEditReply={(replyId, body) =>
                commentOps.onEditCommentReply(entry.id, replyId, body)
              }
              onRemoveReply={(replyId) =>
                commentOps.onRemoveCommentReply(entry.id, replyId)
              }
            />
          );
        // A day boundary emits both the separator and the line in one go; the
        // Fragment keeps both as direct <ul> children so `space-y` still spaces
        // them.
        return separator ? (
          <Fragment key={entry.id}>
            {separator}
            {line}
          </Fragment>
        ) : (
          line
        );
      })}
    </ul>
  );
}
