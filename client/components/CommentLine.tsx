import type { CommentEntry } from "../domain/types";
import { ThreadLine } from "./ThreadLine";

// The Comments-pane thread line (item detail / dailyTask / wiki). A thin wrapper
// over the shared <ThreadLine>, keyed on `data-comment-cursor-id` so App's
// comment keyboard region drives it. Its sibling LogBubble (TimelinePane) wraps
// the same ThreadLine for the Timeline pane's user notes.

interface CommentLineProps {
  comment: CommentEntry;
  /** Hide the timestamp when this comment shares its minute with the one above. */
  showTime: boolean;
  /** Read-only surface (archived item detail) — hides every editing action. */
  readOnly?: boolean;
  /** The keyboard cursor id (a comment OR a reply); rings whichever it targets. */
  cursorId?: string | null;
  /** Clicking a line moves the keyboard cursor onto it (comment OR reply). */
  onCursorTo?: (id: string) => void;
  /** The `e`-key edit target (a comment OR a reply); opens that line's editor. */
  editingId?: string | null;
  /** Clear the keyboard edit target once an editor closes (commit / cancel). */
  onEditingDone?: () => void;
  /** The `r`-key reply target (a top-level comment id); opens its composer. */
  replyingId?: string | null;
  /** Clear the keyboard reply target once the composer closes (exit / blur). */
  onReplyingDone?: () => void;
  onEdit: (body: string) => void;
  onRemove: () => void;
  onSetImportant: (important: boolean) => void;
  onSetReplyImportant: (replyId: string, important: boolean) => void;
  onAddReply: (body: string) => void;
  onEditReply: (replyId: string, body: string) => void;
  onRemoveReply: (replyId: string) => void;
}

export function CommentLine({
  comment,
  showTime,
  readOnly = false,
  cursorId = null,
  onCursorTo,
  editingId = null,
  onEditingDone,
  replyingId = null,
  onReplyingDone,
  onEdit,
  onRemove,
  onSetImportant,
  onSetReplyImportant,
  onAddReply,
  onEditReply,
  onRemoveReply,
}: CommentLineProps) {
  return (
    <ThreadLine
      entry={comment}
      showTime={showTime}
      noun="comment"
      cursorAttr="data-comment-cursor-id"
      onCursorTo={onCursorTo}
      readOnly={readOnly}
      cursorId={cursorId}
      editingId={editingId}
      onEditingDone={onEditingDone}
      replyingId={replyingId}
      onReplyingDone={onReplyingDone}
      onEdit={onEdit}
      onRemove={onRemove}
      onSetImportant={onSetImportant}
      onSetReplyImportant={onSetReplyImportant}
      onAddReply={onAddReply}
      onEditReply={onEditReply}
      onRemoveReply={onRemoveReply}
    />
  );
}
