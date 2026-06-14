import {
  Archive,
  ArrowLeft,
  ArrowUpFromLine,
  ChevronRight,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useState } from "react";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Size,
  STATUS_LABEL,
  type Status,
  type TaskItem,
} from "../domain/types";
import { isMac } from "../lib/platform";
import {
  ageLabel,
  formatDate,
  formatTime,
  SIZE_LABEL,
  STATUS_STYLE,
} from "../lib/visuals";
import { CommentLine } from "./CommentLine";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";
import { CopyButton } from "./CopyButton";
import { ItemRow } from "./ItemRow";
import { MarkdownEditor } from "./MarkdownEditor";
import { MeetingsToggle } from "./MeetingsToggle";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
import { Tooltip } from "./Tooltip";

interface Props {
  item: TaskItem;
  parent: TaskItem | null;
  subItems: TaskItem[];
  // Add subitem(s) from the inline field — text is parsed by `subitemDrafts`
  // (bare line → one inbox subitem; `- [ ]` checklist → bulk, flattened).
  onAddSubitem: (parentId: string, text: string) => void;
  // Promote a subtask to a top-level item (clears `parentId`). Offered on a
  // subitem's own page (the breadcrumb row) and per-row in a parent's Subitems
  // list (SPEC §3.4).
  onPromote: (id: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onToggleDone: (id: string) => void;
  onDelete: (id: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  onChangeDescription: (id: string, md: string) => void;
  onChangeNotes: (id: string, md: string) => void;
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
  // Restore brings an archived item back to the active board (PLAN-FILE-STORAGE
  // Phase 6). There is no per-item archive — archiving is end-of-day only.
  onRestore: (id: string) => void;
  /** Archived items render read-only — view notes without un-archiving. */
  readOnly?: boolean;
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

// Full-page detail view (mirrors MeetingPage's fixed-header / scrolling-body /
// pinned-comments layout). The description, Notes, and Comments are real Lexical
// editors (Markdown round-trip) via MarkdownEditor.
export function DetailPage({
  item,
  parent,
  subItems,
  onAddSubitem,
  onPromote,
  onBack,
  onOpen,
  onChangeStatus,
  onChangeHorizon,
  onChangeSize,
  onToggleStar,
  onRename,
  onToggleDone,
  onDelete,
  onAddTag,
  onRemoveTag,
  onChangeDescription,
  onChangeNotes,
  onAddComment,
  onRemoveComment,
  onEditComment,
  onAddCommentReply,
  onEditCommentReply,
  onRemoveCommentReply,
  onRestore,
  readOnly = false,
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
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title);
  // Start expanded only when there are subitems; collapse by default otherwise.
  const [subitemsCollapsed, setSubitemsCollapsed] = useState(
    subItems.length === 0,
  );

  const startEditTitle = () => {
    setTitleDraft(item.title);
    setEditingTitle(true);
  };
  const commitTitle = () => {
    const t = titleDraft.trim();
    if (t && t !== item.title) onRename(item.id, t);
    setEditingTitle(false);
  };

  const commitTag = () => {
    // Strip leading "#" so "#foo"/"##foo" are stored as "foo".
    const t = tagDraft.trim().replace(/^#+/, "").trim();
    if (t) onAddTag(item.id, t);
    setTagDraft("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Fixed header bar (mirrors MeetingPage): back + splitter + label, with
          the Restore action right-aligned for archived items. Doesn't scroll. On
          macOS the back + label live in the unified titlebar (see TitleBar /
          App), so this bar is dropped there — kept only to host Restore. */}
      {(!isMac || readOnly) && (
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-6 py-3">
          {!isMac && (
            <>
              <button
                type="button"
                onClick={onBack}
                className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
              >
                <ArrowLeft size={16} /> Back
              </button>
              <span className="h-4 w-px bg-slate-300" />
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Todo
              </span>
            </>
          )}
          {/* Right cluster: Restore (archived items) + the Meetings toggle
              (off-mac only — on mac it lives in the titlebar). */}
          <div className="ml-auto flex items-center gap-2">
            {readOnly && (
              <button
                type="button"
                onClick={() => onRestore(item.id)}
                className="flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-3 py-1 text-sm text-white hover:bg-primary-700"
              >
                <RotateCcw size={14} /> Restore
              </button>
            )}
            {!isMac && (
              <MeetingsToggle
                visible={meetingsVisible}
                onToggle={onToggleMeetings}
              />
            )}
          </div>
        </div>
      )}

      {/* Fixed title band: breadcrumb, star + title, meta, tags, the
          status/horizon/size controls, and the supplementary description — all
          stay put with the header while the body below scrolls. */}
      <div className="shrink-0 space-y-3 border-b border-slate-200 px-6 pt-5 pb-4">
        {readOnly && (
          <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">
            <Archive size={14} className="shrink-0" />
            Archived{" "}
            {item.archivedAt && (
              <span title={formatDate(item.archivedAt)}>
                {ageLabel(item.archivedAt)}{" "}
              </span>
            )}
            — read-only. Restore it to edit again.
          </div>
        )}

        {parent && (
          <nav className="flex items-center gap-1 text-sm text-slate-400">
            <button
              type="button"
              onClick={() => onOpen(parent.id)}
              className="cursor-pointer truncate text-slate-500 hover:text-slate-700 hover:underline"
            >
              {parent.title}
            </button>
            <ChevronRight size={14} className="shrink-0" />
            <span className="truncate text-slate-400">{item.title}</span>
            {/* Detach this subtask into a top-level item (SPEC §3.4). */}
            {!readOnly && (
              <button
                type="button"
                onClick={() => onPromote(item.id)}
                title="Promote to top level"
                className="ml-1 flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <ArrowUpFromLine size={12} /> Promote
              </button>
            )}
          </nav>
        )}

        {/* Title row: star + title (left, single-line truncated) with the
            trash action right-aligned. Created/Updated drops to its own muted
            line below so the title can use the full width. */}
        <div>
          <div className="flex items-center gap-3">
            {readOnly ? (
              <Star
                size={16}
                className={item.starred ? "text-amber-400" : "text-slate-200"}
                fill={item.starred ? "currentColor" : "none"}
              />
            ) : (
              <StarButton
                on={item.starred}
                onToggle={() => onToggleStar(item.id)}
              />
            )}
            {editingTitle && !readOnly ? (
              <input
                // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the title
                autoFocus
                spellCheck={false}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    commitTitle();
                  if (e.key === "Escape") setEditingTitle(false);
                }}
                className="flex-1 rounded border border-primary-300 px-1 text-2xl font-semibold text-slate-800 focus:outline-none"
              />
            ) : (
              <h1
                onClick={readOnly ? undefined : startEditTitle}
                title={readOnly ? item.title : "Click to rename"}
                className={[
                  "flex-1 truncate rounded border border-transparent px-1 text-2xl font-semibold text-slate-800",
                  readOnly ? "" : "cursor-text hover:border-slate-200",
                ].join(" ")}
              >
                {item.title}
              </h1>
            )}
            {/* No copy button (the board is the source of truth) — just delete,
                which removes the item and returns to the board. Hidden when the
                item is read-only (archived items use Restore instead). */}
            {!readOnly && (
              <Tooltip label="Delete item">
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete "${item.title}"?`)) {
                      onDelete(item.id);
                      onBack();
                    }
                  }}
                  className="shrink-0 cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
                >
                  <Trash2 size={16} />
                </button>
              </Tooltip>
            )}
          </div>
          <div className="mt-1 text-right text-xs text-slate-400">
            Created {formatDate(item.createdAt)} · Updated{" "}
            {formatDate(item.updatedAt)}
          </div>
        </div>

        {/* tags */}
        <div className="flex flex-wrap items-center gap-2">
          {item.tags.length === 0 && readOnly && (
            <span className="text-sm text-slate-400">No tags</span>
          )}
          {item.tags.map((t) => (
            <span
              key={t}
              className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-sm text-slate-600"
            >
              #{t}
              {!readOnly && (
                <Tooltip label={`Remove tag ${t}`}>
                  <button
                    type="button"
                    onClick={() => onRemoveTag(item.id, t)}
                    className="cursor-pointer text-slate-400 hover:text-slate-600"
                  >
                    <X size={12} />
                  </button>
                </Tooltip>
              )}
            </span>
          ))}
          {!readOnly && (
            <input
              spellCheck={false}
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  commitTag();
              }}
              onBlur={commitTag}
              placeholder="Add tag…"
              className="w-28 rounded border border-slate-200 px-2 py-0.5 text-sm focus:border-primary-300 focus:outline-none"
            />
          )}
        </div>

        {/* controls */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            Status
            {readOnly ? (
              <span
                className={[
                  "rounded px-2 py-0.5 text-xs font-medium",
                  STATUS_STYLE[item.status].chip,
                ].join(" ")}
              >
                {STATUS_LABEL[item.status]}
              </span>
            ) : (
              <StatusPill
                status={item.status}
                onChange={(s) => onChangeStatus(item.id, s)}
              />
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            Horizon
            {readOnly ? (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                {HORIZON_LABEL[item.horizon]}
              </span>
            ) : (
              <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs">
                {HORIZON_ORDER.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => onChangeHorizon(item.id, h)}
                    className={[
                      "cursor-pointer rounded-md px-2 py-0.5",
                      item.horizon === h
                        ? "bg-white shadow text-slate-700"
                        : "text-slate-500",
                    ].join(" ")}
                  >
                    {HORIZON_LABEL[h]}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            Size
            {readOnly ? (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                {item.size ? SIZE_LABEL[item.size] : "—"}
              </span>
            ) : (
              <SizePill
                size={item.size}
                onChange={(s) => onChangeSize(item.id, s)}
              />
            )}
          </div>
        </div>

        {/* Description: supplementary info, borderless and muted — not a
            labelled section. Sits below the controls as the title band's last
            line. A subtle hover background hints it's editable (Notes, being an
            obvious document body, doesn't need the cue). */}
        <MarkdownEditor
          key={`description-${item.id}`}
          value={item.description}
          editable={!readOnly}
          onChange={(md) => onChangeDescription(item.id, md)}
          placeholder="Add a description…"
          minHeight="1.75rem"
          maxHeight="4.5rem"
          bordered={false}
          padding={readOnly ? undefined : "px-2 py-1"}
          textClassName="text-sm text-slate-500"
          className={
            readOnly ? "" : "-mx-2 rounded transition-colors hover:bg-slate-50"
          }
        />
      </div>

      {/* Scrolling body: the Subitems list, a divider, then the Notes as a
          borderless, document-style long-form body with no heading (mirrors the
          MeetingPage notes body). Only this region scrolls, between the fixed
          title band and the Comments pane. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <section>
          <button
            type="button"
            onClick={() => setSubitemsCollapsed((c) => !c)}
            className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-slate-400 transition-colors hover:text-slate-600"
          >
            <ChevronRight
              size={12}
              className={[
                "transition-transform",
                subitemsCollapsed ? "" : "rotate-90",
              ].join(" ")}
            />
            Subitems
            {subItems.length > 0 && (
              <span className="font-normal normal-case">
                ({subItems.length})
              </span>
            )}
          </button>
          {subitemsCollapsed ? null : subItems.length === 0 ? (
            <p className="text-sm text-slate-400">None</p>
          ) : readOnly ? (
            <div className="space-y-0.5">
              {subItems.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center gap-2 px-2 py-1.5 text-sm"
                >
                  <span
                    className={[
                      "rounded px-2 py-0.5 text-xs font-medium",
                      STATUS_STYLE[c.status].chip,
                    ].join(" ")}
                  >
                    {STATUS_LABEL[c.status]}
                  </span>
                  <span
                    className={
                      c.status === "done"
                        ? "text-slate-400 line-through"
                        : "text-slate-600"
                    }
                  >
                    {c.title}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-0.5">
              {subItems.map((c) => (
                <ItemRow
                  key={c.id}
                  item={c}
                  isChild={false}
                  expandable={false}
                  expanded={false}
                  onToggleExpand={() => {}}
                  // Flag a subitem scheduled on a different horizon than its
                  // parent (SPEC §3.4), matching the board's nested-child pill.
                  showHorizonPill={c.horizon !== item.horizon}
                  onOpen={onOpen}
                  onRename={onRename}
                  onToggleDone={onToggleDone}
                  onChangeStatus={onChangeStatus}
                  onChangeHorizon={onChangeHorizon}
                  onChangeSize={onChangeSize}
                  onToggleStar={onToggleStar}
                  onDelete={onDelete}
                  onPromote={onPromote}
                />
              ))}
            </div>
          )}
          {/* Inline add field — top-level items only: a subitem cannot have its
              own subitems (SPEC §3.4), and archived items are read-only. */}
          {!subitemsCollapsed && !readOnly && item.parentId == null && (
            <SubitemAdder parentId={item.id} onAdd={onAddSubitem} />
          )}
        </section>

        {/* Divider between the Subitems list and the Notes body — stands in for
            a "Notes" heading the user didn't want. Bleeds past the body's
            horizontal padding (`-mx-6`) to span the full pane width. */}
        <hr className="-mx-6 my-5 border-slate-200" />

        {/* Notes: the borderless, document-style long-form body (like the
            MeetingPage notes), headingless. The copy button floats at the
            top-right (absolutely positioned) rather than taking its own row, so
            the notes start right under the divider. */}
        <div className="relative">
          <div className="absolute right-0 top-0 z-10">
            <CopyButton getMarkdown={() => item.notes} label="Copy notes" />
          </div>
          <MarkdownEditor
            key={`notes-${item.id}`}
            value={item.notes}
            editable={!readOnly}
            onChange={(md) => onChangeNotes(item.id, md)}
            placeholder="Write notes…"
            minHeight="8rem"
            bordered={false}
            textClassName="text-base text-slate-700"
          />
        </div>
      </div>

      {/* Bottom Comments pane: a fixed-height (~30vh), collapsible
          activity-log-style region that scrolls independently of the detail
          above it, with the composer pinned at its bottom. Comments are
          bottom-aligned (newest near the composer) and auto-scrolled, mirroring
          the activity log. */}
      <CommentsPane
        count={item.comments.length}
        resetKey={item.id}
        subPaneHeight={subPaneHeight}
        onResizeSubPane={onResizeSubPane}
        collapsed={subPaneCollapsed}
        onToggleCollapsed={onToggleBottom}
        active={commentsActive}
        composer={
          // Pinned composer. Reuses the activity-log Composer so comment entry
          // matches the timeline: Enter sends, Shift+Enter inserts a newline.
          // Keyed per item so switching items resets the draft. Omitted when
          // the item is read-only (archived).
          readOnly ? undefined : (
            <Composer
              key={`comment-composer-${item.id}`}
              onSend={(md) => onAddComment(item.id, md)}
              onArrowUpAtTop={onComposerArrowUp}
              onFocus={onComposerFocus}
              placeholder="Add a comment…  (Enter to send)"
            />
          )
        }
      >
        {item.comments.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No comments yet.</p>
          </div>
        ) : (
          // Slack-style timeline (like the activity log): a fixed time gutter,
          // the comment body as borderless read-only Markdown, and hover-revealed
          // reply/edit/delete over a one-level reply thread. Repeated minutes
          // collapse their timestamp.
          <ul className="flex min-h-full flex-col justify-end space-y-0.5">
            {item.comments.map((c, i) => (
              <CommentLine
                key={c.id}
                comment={c}
                showTime={
                  i === 0 ||
                  formatTime(c.createdAt) !==
                    formatTime(item.comments[i - 1].createdAt)
                }
                readOnly={readOnly}
                cursorId={commentCursorId}
                editingId={commentEditingId}
                onEditingDone={onCommentEditingDone}
                onEdit={(body) => onEditComment(item.id, c.id, body)}
                onRemove={() => onRemoveComment(item.id, c.id)}
                onAddReply={(body) => onAddCommentReply(item.id, c.id, body)}
                onEditReply={(replyId, body) =>
                  onEditCommentReply(item.id, c.id, replyId, body)
                }
                onRemoveReply={(replyId) =>
                  onRemoveCommentReply(item.id, c.id, replyId)
                }
              />
            ))}
          </ul>
        )}
      </CommentsPane>
    </div>
  );
}

// Inline subitem add field at the foot of the Subitems list. A textarea so a
// `- [ ]` checklist can be pasted for bulk add, but it behaves like a one-liner:
// Enter sends, Shift+Enter inserts a newline (mirrors the Composer). The field
// is cleared and kept focused after each send for rapid entry.
function SubitemAdder({
  parentId,
  onAdd,
}: {
  parentId: string;
  onAdd: (parentId: string, text: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const text = draft.trim();
    if (text) onAdd(parentId, text);
    setDraft("");
  };
  return (
    <textarea
      rows={1}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        // Skip while an IME composition is active so confirming a
        // Japanese/CJK conversion with Enter doesn't submit the subitem.
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commit();
        }
      }}
      placeholder="Add subitem…  (Shift+Enter for a checklist)"
      className="mt-1 w-full resize-none rounded border border-transparent px-2 py-1.5 text-sm text-slate-600 hover:border-slate-200 focus:border-primary-300 focus:outline-none"
    />
  );
}
