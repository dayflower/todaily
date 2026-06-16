import { ArrowLeft } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { usePaneLayout } from "../contexts/PaneLayoutContext";
import { type CommentOps, isCommentEntry } from "../domain/comments";
import type { MeetingItem } from "../domain/types";
import { isMac } from "../lib/platform";
import { formatDate, formatTime } from "../lib/visuals";
import { CommentLine } from "./CommentLine";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";
import { CopyButton } from "./CopyButton";
import { MarkdownEditor } from "./MarkdownEditor";
import { MeetingsToggle } from "./MeetingsToggle";
import { StarButton } from "./StarButton";
import { SystemLine } from "./SystemLine";
import { TagInput } from "./TagInput";

interface Props {
  /** The meeting being viewed, or null while loading / once it no longer exists
   *  (meetings are day-scoped — at end-of-day they leave the list for the vault). */
  meeting: MeetingItem | null;
  onBack: () => void;
  /** Persist the edited notes body (App debounces the write through the store). */
  onChangeNotes: (id: string, md: string) => void;
  /** Toggle the meeting's importance (star). */
  onToggleStar: (id: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  /** The Comments-pane callback bundle, pre-bound to this meeting by App. */
  commentOps: CommentOps;
  /** The keyboard-cursored comment/reply id, or null (App owns the comments region). */
  commentCursorId?: string | null;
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
  /** ↑ at the comment composer's first line — jump the cursor to the newest comment. */
  onComposerArrowUp?: () => void;
  /** Focus entered the comment composer — App leaves the comments region (ring clears). */
  onComposerFocus?: () => void;
  /** Height (px) of the Comments pane, set by the draggable boundary. */
  subPaneHeight: number;
  /** Begins a Sub pane drag (from `useDragResize`). */
  onResizeSubPane: (e: ReactPointerEvent) => void;
}

// A fixed (non-scrolling) top bar: the back button, a splitter, and a small
// "Meeting notes" label that names the page (the body below it scrolls). Shared
// by both the loaded and the "no longer in today's list" states.
function Header({
  onBack,
  meetingsVisible,
  onToggleMeetings,
}: {
  onBack: () => void;
  meetingsVisible: boolean;
  onToggleMeetings: () => void;
}) {
  // On macOS this header lives in the unified titlebar (see TitleBar / App).
  if (isMac) return null;
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 px-6">
      <button
        type="button"
        onClick={onBack}
        className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <span className="h-4 w-px bg-slate-300" />
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Meeting notes
      </span>
      <MeetingsToggle
        visible={meetingsVisible}
        onToggle={onToggleMeetings}
        className="ml-auto"
      />
    </div>
  );
}

// Full-page meeting notes view (Notion-style): a fixed "Meeting notes" header, a
// borderless long-form Markdown body (the `notes` field), and a Slack-style
// Comments pane pinned at the bottom — three vertical panes, only the body
// scrolls. Opened from a Meetings-list link (`#/meeting/:id`).
export function MeetingPage({
  meeting,
  onBack,
  onChangeNotes,
  onToggleStar,
  onAddTag,
  onRemoveTag,
  commentOps,
  commentCursorId = null,
  commentEditingId = null,
  onCommentEditingDone,
  commentReplyingId = null,
  onCommentReplyingDone,
  commentsActive = false,
  onComposerArrowUp,
  onComposerFocus,
  subPaneHeight,
  onResizeSubPane,
}: Props) {
  const { subPaneCollapsed, toggleBottom, meetingsVisible, toggleMeetings } =
    usePaneLayout();
  if (!meeting) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <Header
          onBack={onBack}
          meetingsVisible={meetingsVisible}
          onToggleMeetings={toggleMeetings}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <p className="text-sm text-slate-400">
            This meeting is no longer in today's list. Its notes were exported
            to the vault at end of day.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        onBack={onBack}
        meetingsVisible={meetingsVisible}
        onToggleMeetings={toggleMeetings}
      />

      {/* Fixed title + tags + meta — stay put with the header while the notes
          scroll. Title (left, single-line truncated) with the copy action
          right-aligned, then the tags, then Created/Updated on its own muted
          line below (which doubles as a spacer before the notes). */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-1">
        <StarButton
          on={meeting.starred}
          onToggle={() => onToggleStar(meeting.id)}
        />
        <h1
          title={meeting.title}
          className="flex-1 truncate text-2xl font-semibold text-slate-800"
        >
          {meeting.title}
        </h1>
        <CopyButton getMarkdown={() => meeting.notes} />
      </div>
      <TagInput
        tags={meeting.tags}
        onAdd={(t) => onAddTag(meeting.id, t)}
        onRemove={(t) => onRemoveTag(meeting.id, t)}
        className="flex shrink-0 flex-wrap items-center gap-1.5 px-6 pt-2 pb-1"
      />
      <div className="shrink-0 border-b border-slate-200 px-6 pb-6 text-right text-xs text-slate-400">
        Created {formatDate(meeting.createdAt)} · Updated{" "}
        {formatDate(meeting.updatedAt)}
      </div>

      {/* Body: the notes editor — the only scrolling pane, between the fixed
          title above and the fixed Comments pane below. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-6">
        {/* Notes as the page body — a borderless, document-style editor
            (Notion-like) rather than a labelled textarea box. */}
        <MarkdownEditor
          // Remount when switching meetings so the editor re-controls cleanly.
          key={`notes-${meeting.id}`}
          value={meeting.notes}
          onChange={(md) => onChangeNotes(meeting.id, md)}
          placeholder="Write the notes…"
          minHeight="12rem"
          bordered={false}
          textClassName="text-base text-slate-700"
          // Opening a meeting lands the cursor in its notes, ready to type (the
          // editor remounts per meeting via its `key`, so this fires once per
          // open, not on every keystroke).
          autoFocus
          // A longer debounce: each onChange persists the whole field.
          onChangeDebounceMs={600}
        />
      </div>

      {/* Bottom Comments pane: a fixed-height, collapsible activity-log-style
          region with the composer pinned at its bottom (mirrors the item
          DetailPage). */}
      <CommentsPane
        count={meeting.logs.filter(isCommentEntry).length}
        resetKey={meeting.id}
        subPaneHeight={subPaneHeight}
        onResizeSubPane={onResizeSubPane}
        collapsed={subPaneCollapsed}
        onToggleCollapsed={toggleBottom}
        active={commentsActive}
        composer={
          <Composer
            key={`meeting-comment-composer-${meeting.id}`}
            onSend={commentOps.onAddComment}
            onArrowUpAtTop={onComposerArrowUp}
            onFocus={onComposerFocus}
            placeholder="Add a comment…  (Enter to send)"
          />
        }
      >
        {meeting.logs.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No comments yet.</p>
          </div>
        ) : (
          <ul className="flex min-h-full flex-col justify-end space-y-0.5">
            {meeting.logs.map((entry, i) => {
              const showTime =
                i === 0 ||
                formatTime(entry.createdAt) !==
                  formatTime(meeting.logs[i - 1].createdAt);
              if (entry.kind === "system") {
                return (
                  <SystemLine
                    key={entry.id}
                    entry={entry}
                    showTime={showTime}
                    mergeDown={meeting.logs[i + 1]?.kind === "system"}
                  />
                );
              }
              return (
                <CommentLine
                  key={entry.id}
                  comment={entry}
                  showTime={showTime}
                  cursorId={commentCursorId}
                  editingId={commentEditingId}
                  onEditingDone={onCommentEditingDone}
                  replyingId={commentReplyingId}
                  onReplyingDone={onCommentReplyingDone}
                  onEdit={(body) => commentOps.onEditComment(entry.id, body)}
                  onRemove={() => commentOps.onRemoveComment(entry.id)}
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
            })}
          </ul>
        )}
      </CommentsPane>
    </div>
  );
}
