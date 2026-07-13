import type { PointerEvent as ReactPointerEvent } from "react";
import { type CommentOps, isCommentEntry } from "../domain/comments";
import type { EntryLog } from "../domain/types";
import { CommentList } from "./CommentList";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";

/**
 * The comment-pane prop bundle App owns and hands identically to every note
 * surface (item / dailyTask / wiki). Mirrors the `itemOps` / `noteOps` bundles —
 * App builds it once and spreads it into each page, which forwards it here.
 * Lives in a component file (not `domain/`) because it carries a React type.
 */
export interface CommentPaneProps {
  /** The keyboard-cursored comment/reply id, or null (App owns the comments region). */
  commentCursorId?: string | null;
  /** Clicking a comment/reply moves the keyboard cursor onto it. */
  onCommentCursorTo?: (id: string) => void;
  /** The `e`-key edit target (a comment or reply), or null. */
  commentEditingId?: string | null;
  /** Clear the keyboard edit target once a comment/reply editor closes. */
  onCommentEditingDone?: () => void;
  /** The `r`-key reply target (a top-level comment id), or null. */
  commentReplyingId?: string | null;
  /** Clear the keyboard reply target once the composer closes. */
  onCommentReplyingDone?: () => void;
  /** Whether the comments region is active — underlines the Comments header. */
  commentsActive?: boolean;
  /**
   * Collapsed state of the Comments pane — its own flag now that Comments lives
   * in the right column (independent of the center Sub pane's `subPaneCollapsed`).
   */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Whether read-only system milestones show in the thread (view preference). */
  showSystemMessages: boolean;
  /** Flip the system-message visibility from the Comments header. */
  onToggleSystemMessages: () => void;
  /** ↑ at the comment composer's first line — jump the cursor to the newest comment. */
  onComposerArrowUp?: () => void;
  /** Focus entered the comment composer — App leaves the comments region (ring clears). */
  onComposerFocus?: () => void;
  /** Height (px) of the Comments pane, set by the draggable boundary. */
  subPaneHeight: number;
  /** Begins a Sub pane drag (from `useDragResize`). */
  onResizeSubPane: (e: ReactPointerEvent) => void;
}

interface Props extends CommentPaneProps {
  /** The entity's activity log — its comment entries make the thread. */
  logs: EntryLog[];
  /** The Comments-pane callback bundle, pre-bound to this entity by App. */
  commentOps: CommentOps;
  /** Identity of the current page; CommentsPane re-scrolls on switch. */
  resetKey: string;
  /** Composer `key` — switching it resets the draft when the page changes. */
  composerKey: string;
  /** Read-only surface (archived item) — omits the composer, hides edit actions. */
  readOnly?: boolean;
}

// The bottom Comments pane shared by the item / dailyTask / wiki note surfaces:
// a fixed-height (~30vh), collapsible activity-log-style region that scrolls
// independently of the body above it, with the composer pinned at its bottom.
// Comments are bottom-aligned (newest near the composer) and auto-scrolled,
// mirroring the activity log. The three surfaces differ only in their entity
// (logs / commentOps / keys); everything else is identical, so they share this.
export function CommentsRegion({
  logs,
  commentOps,
  resetKey,
  composerKey,
  readOnly = false,
  commentCursorId,
  onCommentCursorTo,
  commentEditingId,
  onCommentEditingDone,
  commentReplyingId,
  onCommentReplyingDone,
  commentsActive,
  showSystemMessages,
  onToggleSystemMessages,
  onComposerArrowUp,
  onComposerFocus,
  subPaneHeight,
  onResizeSubPane,
  collapsed,
  onToggleCollapsed,
}: Props) {
  // Hide read-only system milestones when the view preference is off (the count
  // badge stays comment-only regardless — system entries never counted).
  const visibleLogs = showSystemMessages ? logs : logs.filter(isCommentEntry);
  return (
    <CommentsPane
      count={logs.filter(isCommentEntry).length}
      resetKey={resetKey}
      subPaneHeight={subPaneHeight}
      onResizeSubPane={onResizeSubPane}
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      active={commentsActive}
      showSystemMessages={showSystemMessages}
      onToggleSystemMessages={onToggleSystemMessages}
      composer={
        // Pinned composer. Reuses the activity-log Composer so comment entry
        // matches the timeline: Enter sends, Shift+Enter inserts a newline.
        // Keyed per entity so switching pages resets the draft. Omitted when
        // the surface is read-only (archived).
        readOnly ? undefined : (
          <Composer
            key={composerKey}
            onSend={commentOps.onAddComment}
            onArrowUpAtTop={onComposerArrowUp}
            onFocus={onComposerFocus}
            placeholder="Add a comment…  (Enter to send)"
            // Right-column comment composer: its own Tab stop / region (not the
            // center capture composer) and out of the ⌘↩ shortcut target.
            dataPane="comment-composer"
            shortcutTarget={false}
          />
        )
      }
    >
      <CommentList
        logs={visibleLogs}
        commentOps={commentOps}
        readOnly={readOnly}
        commentCursorId={commentCursorId}
        onCommentCursorTo={onCommentCursorTo}
        commentEditingId={commentEditingId}
        onCommentEditingDone={onCommentEditingDone}
        commentReplyingId={commentReplyingId}
        onCommentReplyingDone={onCommentReplyingDone}
      />
    </CommentsPane>
  );
}
