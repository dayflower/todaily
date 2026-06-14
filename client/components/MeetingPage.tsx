import { ArrowLeft, X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useState } from "react";
import type { MeetingItem } from "../domain/types";
import { isMac } from "../lib/platform";
import { formatDate, formatTime } from "../lib/visuals";
import { CommentLine } from "./CommentLine";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";
import { CopyButton } from "./CopyButton";
import { MarkdownEditor } from "./MarkdownEditor";
import { MeetingsToggle } from "./MeetingsToggle";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The meeting being viewed, or null while loading / once it no longer exists
   *  (meetings are day-scoped — at end-of-day they leave the list for the vault). */
  meeting: MeetingItem | null;
  onBack: () => void;
  /** Persist the edited notes body (App debounces the write through the store). */
  onChangeNotes: (id: string, md: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  onAddComment: (id: string, body: string) => void;
  onRemoveComment: (id: string, commentId: string) => void;
  onEditComment: (id: string, commentId: string, body: string) => void;
  onAddCommentReply: (id: string, commentId: string, body: string) => void;
  onEditCommentReply: (
    id: string,
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  onRemoveCommentReply: (
    id: string,
    commentId: string,
    replyId: string,
  ) => void;
  /** The keyboard-cursored comment/reply id, or null (App owns the comments region). */
  commentCursorId?: string | null;
  /** The `e`-key edit target (a comment or reply), or null. */
  commentEditingId?: string | null;
  /** Clear the keyboard edit target once a comment/reply editor closes. */
  onCommentEditingDone?: () => void;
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
  /** Bottom-pane collapse — the shared App flag (comments + activity together). */
  subPaneCollapsed: boolean;
  onToggleBottom: () => void;
  /** Meetings-pane visibility + toggle (hosted at the header's right edge off-mac). */
  meetingsVisible: boolean;
  onToggleMeetings: () => void;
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
  onAddTag,
  onRemoveTag,
  onAddComment,
  onRemoveComment,
  onEditComment,
  onAddCommentReply,
  onEditCommentReply,
  onRemoveCommentReply,
  commentCursorId = null,
  commentEditingId = null,
  onCommentEditingDone,
  commentsActive = false,
  onComposerArrowUp,
  onComposerFocus,
  subPaneHeight,
  onResizeSubPane,
  subPaneCollapsed,
  onToggleBottom,
  meetingsVisible,
  onToggleMeetings,
}: Props) {
  const [tagDraft, setTagDraft] = useState("");

  if (!meeting) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <Header
          onBack={onBack}
          meetingsVisible={meetingsVisible}
          onToggleMeetings={onToggleMeetings}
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

  const commitTag = () => {
    // Strip leading "#" so "#foo"/"##foo" are stored as "foo".
    const t = tagDraft.trim().replace(/^#+/, "").trim();
    if (t) onAddTag(meeting.id, t);
    setTagDraft("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        onBack={onBack}
        meetingsVisible={meetingsVisible}
        onToggleMeetings={onToggleMeetings}
      />

      {/* Fixed title + meta + tags — stay put with the header while the notes
          scroll. Title (left, single-line truncated) with the copy action
          right-aligned, then Created/Updated on its own muted line. */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-1">
        <h1
          title={meeting.title}
          className="flex-1 truncate text-2xl font-semibold text-slate-800"
        >
          {meeting.title}
        </h1>
        <CopyButton getMarkdown={() => meeting.notes} />
      </div>
      <div className="shrink-0 px-6 pb-1 text-right text-xs text-slate-400">
        Created {formatDate(meeting.createdAt)} · Updated{" "}
        {formatDate(meeting.updatedAt)}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-6 pt-2 pb-2">
        {/* `?? []` guards a meeting persisted before `tags` existed; the store
            backfills it on next load, but this keeps the session from crashing. */}
        {(meeting.tags ?? []).map((t) => (
          <span
            key={t}
            className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
          >
            #{t}
            <Tooltip label={`Remove tag ${t}`}>
              <button
                type="button"
                onClick={() => onRemoveTag(meeting.id, t)}
                className="cursor-pointer text-slate-400 hover:text-slate-600"
              >
                <X size={12} />
              </button>
            </Tooltip>
          </span>
        ))}
        <input
          spellCheck={false}
          value={tagDraft}
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commitTag();
          }}
          onBlur={commitTag}
          placeholder="Add tag…"
          className="w-24 rounded border border-slate-200 px-2 py-0.5 text-xs focus:border-primary-300 focus:outline-none"
        />
      </div>

      {/* Body: the notes editor — the only scrolling pane, between the fixed
          title above and the fixed Comments pane below. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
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
        count={meeting.comments.length}
        resetKey={meeting.id}
        subPaneHeight={subPaneHeight}
        onResizeSubPane={onResizeSubPane}
        collapsed={subPaneCollapsed}
        onToggleCollapsed={onToggleBottom}
        active={commentsActive}
        composer={
          <Composer
            key={`meeting-comment-composer-${meeting.id}`}
            onSend={(md) => onAddComment(meeting.id, md)}
            onArrowUpAtTop={onComposerArrowUp}
            onFocus={onComposerFocus}
            placeholder="Add a comment…  (Enter to send)"
          />
        }
      >
        {meeting.comments.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No comments yet.</p>
          </div>
        ) : (
          <ul className="flex min-h-full flex-col justify-end space-y-0.5">
            {meeting.comments.map((c, i) => (
              <CommentLine
                key={c.id}
                comment={c}
                showTime={
                  i === 0 ||
                  formatTime(c.createdAt) !==
                    formatTime(meeting.comments[i - 1].createdAt)
                }
                cursorId={commentCursorId}
                editingId={commentEditingId}
                onEditingDone={onCommentEditingDone}
                onEdit={(body) => onEditComment(meeting.id, c.id, body)}
                onRemove={() => onRemoveComment(meeting.id, c.id)}
                onAddReply={(body) => onAddCommentReply(meeting.id, c.id, body)}
                onEditReply={(replyId, body) =>
                  onEditCommentReply(meeting.id, c.id, replyId, body)
                }
                onRemoveReply={(replyId) =>
                  onRemoveCommentReply(meeting.id, c.id, replyId)
                }
              />
            ))}
          </ul>
        )}
      </CommentsPane>
    </div>
  );
}
