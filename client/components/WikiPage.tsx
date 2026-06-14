import { ArrowLeft, Trash2, X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useState } from "react";
import type { WikiPage as WikiPageModel } from "../domain/types";
import { isMac } from "../lib/platform";
import { formatDate, formatTime } from "../lib/visuals";
import { CommentLine } from "./CommentLine";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";
import { CopyButton } from "./CopyButton";
import { CopyTextButton } from "./CopyTextButton";
import { MarkdownEditor } from "./MarkdownEditor";
import { MeetingsToggle } from "./MeetingsToggle";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The page name from the `#/wiki/:name` route (the wikilink target). */
  name: string;
  /** The loaded page, or null while loading / before it exists (SPEC §6.7). */
  page: WikiPageModel | null;
  loading: boolean;
  onBack: () => void;
  /** Rename the page to `newName` (App moves the file + navigates). */
  onRename: (newName: string) => void;
  /** Delete the page (App removes the file + returns to the board). */
  onDelete: () => void;
  /** Persist the edited body; App debounces the write through the store. */
  onChangeBody: (body: string) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onAddComment: (body: string) => void;
  onRemoveComment: (commentId: string) => void;
  onEditComment: (commentId: string, body: string) => void;
  onAddCommentReply: (commentId: string, body: string) => void;
  onEditCommentReply: (
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  onRemoveCommentReply: (commentId: string, replyId: string) => void;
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
// "Wiki" label that names the page (the body below it scrolls). Shared by the
// loading and loaded states (mirrors MeetingPage's Header).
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
    <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-6 py-3">
      <button
        type="button"
        onClick={onBack}
        className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <span className="h-4 w-px bg-slate-300" />
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Wiki
      </span>
      <MeetingsToggle
        visible={meetingsVisible}
        onToggle={onToggleMeetings}
        className="ml-auto"
      />
    </div>
  );
}

// Full-page standalone Wiki view (SPEC §6.7), structured like the Meeting notes
// view: a fixed "Wiki" header, a fixed page title + tags row, a borderless
// long-form Markdown body (the only scrolling pane), and a Slack-style comment
// pane pinned at the bottom. Opened from any `[[Name]]` wikilink. A page that
// doesn't exist yet opens empty and is created on the first edit (Obsidian-style).
export function WikiPage({
  name,
  page,
  loading,
  onBack,
  onRename,
  onDelete,
  onChangeBody,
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
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);

  const comments = page?.comments ?? [];

  const startEditName = () => {
    setNameDraft(name);
    setEditingName(true);
  };
  const commitName = () => {
    const next = nameDraft.trim();
    if (next && next !== name) onRename(next);
    setEditingName(false);
  };

  const commitTag = () => {
    // Strip leading "#" so "#foo"/"##foo" are stored as "foo".
    const t = tagDraft.trim().replace(/^#+/, "").trim();
    if (t) onAddTag(t);
    setTagDraft("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        onBack={onBack}
        meetingsVisible={meetingsVisible}
        onToggleMeetings={onToggleMeetings}
      />

      {/* Fixed title + tags — stay put with the header while the body scrolls.
          The title is click-to-edit (rename); a trash button deletes an
          existing page (mirrors the item DetailPage). */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-1">
        {editingName ? (
          <input
            // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the title
            autoFocus
            spellCheck={false}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) commitName();
              if (e.key === "Escape") setEditingName(false);
            }}
            className="flex-1 rounded border border-primary-300 px-1 text-2xl font-semibold text-slate-800 focus:outline-none"
          />
        ) : (
          <h1
            onClick={startEditName}
            title="Click to rename"
            className="flex-1 truncate cursor-text rounded border border-transparent px-1 text-2xl font-semibold text-slate-800 hover:border-slate-200"
          >
            {name}
          </h1>
        )}
        {!loading && page === null && (
          <span className="shrink-0 text-xs text-slate-400">
            New page — type to create it
          </span>
        )}
        <CopyTextButton getText={() => name} label="Copy title" />
        {!loading && <CopyButton getMarkdown={() => page?.body ?? ""} />}
        {!loading && page !== null && (
          <Tooltip label="Delete page">
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete wiki page "${name}"?`)) onDelete();
              }}
              className="shrink-0 cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
            >
              <Trash2 size={16} />
            </button>
          </Tooltip>
        )}
      </div>
      {/* Created/Updated on its own muted line (mirrors the item / meeting
          pages). A wiki page has no frontmatter timestamps — these come from the
          file's stat (birthtime / mtime), so they only show for a saved page. */}
      {page && (page.createdAt || page.updatedAt) && (
        <div className="shrink-0 px-6 pb-1 text-right text-xs text-slate-400">
          {page.createdAt && <>Created {formatDate(page.createdAt)}</>}
          {page.createdAt && page.updatedAt && " · "}
          {page.updatedAt && <>Updated {formatDate(page.updatedAt)}</>}
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-6 pt-2 pb-2">
        {(page?.tags ?? []).map((t) => (
          <span
            key={t}
            className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600"
          >
            #{t}
            <Tooltip label={`Remove tag ${t}`}>
              <button
                type="button"
                onClick={() => onRemoveTag(t)}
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

      {/* Body: the only scrolling pane, between the fixed title above and the
          fixed Comments pane below. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {loading ? (
          <div className="text-sm text-slate-400">Loading…</div>
        ) : (
          <MarkdownEditor
            // Remount when navigating between pages so the editor re-controls
            // from the new body cleanly.
            key={`wiki-${name}`}
            value={page?.body ?? ""}
            onChange={onChangeBody}
            // Opening a page lands the cursor in the body, ready to type —
            // whether it's a brand-new scratch page or an existing one. The
            // editor remounts per page (its `key`) so this fires once per open,
            // not on every keystroke.
            autoFocus
            placeholder="Write…"
            minHeight="12rem"
            bordered={false}
            textClassName="text-base text-slate-700"
            // A longer debounce than the default: each onChange persists the
            // whole file, so coalesce keystrokes into fewer writes.
            onChangeDebounceMs={600}
          />
        )}
      </div>

      {/* Bottom Comments pane: a fixed-height, collapsible activity-log-style
          region with the composer pinned at its bottom (mirrors MeetingPage /
          the item DetailPage). */}
      <CommentsPane
        count={comments.length}
        resetKey={name}
        subPaneHeight={subPaneHeight}
        onResizeSubPane={onResizeSubPane}
        collapsed={subPaneCollapsed}
        onToggleCollapsed={onToggleBottom}
        active={commentsActive}
        composer={
          <Composer
            key={`wiki-comment-composer-${name}`}
            onSend={onAddComment}
            onArrowUpAtTop={onComposerArrowUp}
            onFocus={onComposerFocus}
            placeholder="Add a comment…  (Enter to send)"
          />
        }
      >
        {comments.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No comments yet.</p>
          </div>
        ) : (
          <ul className="flex min-h-full flex-col justify-end space-y-0.5">
            {comments.map((c, i) => (
              <CommentLine
                key={c.id}
                comment={c}
                showTime={
                  i === 0 ||
                  formatTime(c.createdAt) !==
                    formatTime(comments[i - 1].createdAt)
                }
                cursorId={commentCursorId}
                editingId={commentEditingId}
                onEditingDone={onCommentEditingDone}
                onEdit={(body) => onEditComment(c.id, body)}
                onRemove={() => onRemoveComment(c.id)}
                onAddReply={(body) => onAddCommentReply(c.id, body)}
                onEditReply={(replyId, body) =>
                  onEditCommentReply(c.id, replyId, body)
                }
                onRemoveReply={(replyId) => onRemoveCommentReply(c.id, replyId)}
              />
            ))}
          </ul>
        )}
      </CommentsPane>
    </div>
  );
}
