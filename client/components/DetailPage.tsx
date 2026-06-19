import {
  Archive,
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  ChevronRight,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import { usePaneLayout } from "../contexts/PaneLayoutContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { type CommentOps, isCommentEntry } from "../domain/comments";
import {
  HORIZON_LABEL,
  HORIZON_PICK_ORDER,
  type ItemOps,
  type NoteOps,
  STATUS_LABEL,
  type TaskItem,
} from "../domain/types";
import { isMac } from "../lib/platform";
import { ageLabel, formatDate, SIZE_LABEL, STATUS_STYLE } from "../lib/visuals";
import { CommentList } from "./CommentList";
import { CommentsPane } from "./CommentsPane";
import { Composer } from "./Composer";
import { CopyButton } from "./CopyButton";
import { ItemRow } from "./ItemRow";
import { MarkdownEditor } from "./MarkdownEditor";
import { MeetingsToggle } from "./MeetingsToggle";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
import { TagInput } from "./TagInput";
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
  // list (SPEC#sub-todos).
  onPromote: (id: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** The id-taking item-mutation callbacks (status/horizon/size/star/rename/
   *  done/delete/tags), bundled by App. Drives both this item and its subitem
   *  rows, so the callbacks stay id-taking rather than pre-bound. */
  itemOps: ItemOps;
  /** The description + notes editors' change callbacks, bundled by App. */
  noteOps: NoteOps;
  /** The Comments-pane callback bundle, pre-bound to this item by App. */
  commentOps: CommentOps;
  // Restore brings an archived item back to the active board.
  // There is no per-item archive — archiving is end-of-day only.
  onRestore: (id: string) => void;
  /** Archived items render read-only — view notes without un-archiving. */
  readOnly?: boolean;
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
  /** ↑ at the comment composer's first line — jump the cursor to the newest comment. */
  onComposerArrowUp?: () => void;
  /** Focus entered the comment composer — App leaves the comments region (ring clears). */
  onComposerFocus?: () => void;
  /** Height (px) of the Comments pane, set by the draggable boundary. */
  subPaneHeight: number;
  /** Begins a Sub pane drag (from `useDragResize`). */
  onResizeSubPane: (e: ReactPointerEvent) => void;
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
  itemOps,
  noteOps,
  commentOps,
  onRestore,
  readOnly = false,
  commentCursorId = null,
  onCommentCursorTo,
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
  const dayAnchor = useDayAnchor();
  const spellCheck = useSpellCheck();
  const confirm = useConfirm();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title);
  // Free-text due date editing (SPEC#due) — same click-to-edit / commit-on-blur
  // pattern as the title; the store normalises a blank draft back to `null`.
  const [editingDue, setEditingDue] = useState(false);
  const [dueDraft, setDueDraft] = useState(item.due ?? "");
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
    if (t && t !== item.title) itemOps.onRename(item.id, t);
    setEditingTitle(false);
  };

  const startEditDue = () => {
    setDueDraft(item.due ?? "");
    setEditingDue(true);
  };
  const commitDue = () => {
    const next = dueDraft.trim();
    if (next !== (item.due ?? "")) itemOps.onChangeDue(item.id, next || null);
    setEditingDue(false);
  };
  const clearDue = () => {
    if (item.due) itemOps.onChangeDue(item.id, null);
    setDueDraft("");
    setEditingDue(false);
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
                onToggle={toggleMeetings}
              />
            )}
          </div>
        </div>
      )}

      {/* Fixed title band: breadcrumb, star + title, tags, meta, the
          status/horizon/size controls, and the supplementary description — all
          stay put with the header while the body below scrolls. */}
      <div className="shrink-0 space-y-3 border-b border-slate-200 px-6 pt-5 pb-3">
        {readOnly && (
          <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">
            <Archive size={14} className="shrink-0" />
            Archived{" "}
            {item.archivedAt && (
              <span title={formatDate(item.archivedAt)}>
                {ageLabel(item.archivedAt, dayAnchor ?? undefined)}{" "}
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
            {/* Detach this subtask into a top-level item (SPEC#sub-todos). */}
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
            trash action right-aligned. */}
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
              onToggle={() => itemOps.onToggleStar(item.id)}
            />
          )}
          {/* checkbox: quick done toggle, mirroring ItemRow */}
          {readOnly ? (
            <span
              className={[
                "size-5 shrink-0 rounded border-2 grid place-items-center",
                item.status === "done"
                  ? "bg-primary-500 border-primary-500 text-white"
                  : "border-slate-300",
              ].join(" ")}
            >
              {item.status === "done" && <Check size={14} strokeWidth={3} />}
            </span>
          ) : (
            <Tooltip
              label={
                item.status === "dropped"
                  ? "Dropped"
                  : item.status === "done"
                    ? "Mark as not done"
                    : "Mark as done"
              }
            >
              <button
                type="button"
                disabled={item.status === "dropped"}
                onClick={() => itemOps.onToggleDone(item.id)}
                className={[
                  "size-5 shrink-0 rounded border-2 grid place-items-center transition-colors duration-150",
                  item.status === "done"
                    ? "cursor-pointer bg-primary-500 border-primary-500 text-white active:scale-90"
                    : item.status === "dropped"
                      ? "cursor-not-allowed border-slate-200 bg-slate-50"
                      : "cursor-pointer border-slate-300 hover:border-slate-400 active:scale-90",
                ].join(" ")}
              >
                {item.status === "done" && (
                  <Check
                    size={14}
                    strokeWidth={3}
                    className="animate-check-pop"
                  />
                )}
              </button>
            </Tooltip>
          )}
          {editingTitle && !readOnly ? (
            <input
              // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the title
              autoFocus
              spellCheck={spellCheck}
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
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Delete "${item.title}"?`,
                      tone: "danger",
                    })
                  ) {
                    itemOps.onDelete(item.id);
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

        {/* tags */}
        <TagInput
          tags={item.tags}
          onAdd={(t) => itemOps.onAddTag(item.id, t)}
          onRemove={(t) => itemOps.onRemoveTag(item.id, t)}
          readOnly={readOnly}
          size="sm"
          className="flex flex-wrap items-center gap-2"
        />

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
                onChange={(s) => itemOps.onChangeStatus(item.id, s)}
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
              <div className="relative grid grid-cols-4 rounded-lg bg-slate-100 p-0.5 text-xs">
                {/* A single white pill that slides between the four equal
                    columns instead of the bg jumping per-button — mirrors the
                    list/kanban toggle in BoardPane. Hidden when the item sits
                    on a horizon outside the picker (e.g. archived). */}
                {(HORIZON_PICK_ORDER as TaskItem["horizon"][]).indexOf(
                  item.horizon,
                ) >= 0 && (
                  <span
                    aria-hidden
                    className="absolute inset-y-0.5 left-0.5 w-[calc(25%-0.0625rem)] rounded-md bg-white shadow transition-transform duration-200 ease-out"
                    style={{
                      transform: `translateX(${
                        (HORIZON_PICK_ORDER as TaskItem["horizon"][]).indexOf(
                          item.horizon,
                        ) * 100
                      }%)`,
                    }}
                  />
                )}
                {HORIZON_PICK_ORDER.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => itemOps.onChangeHorizon(item.id, h)}
                    className={[
                      "relative z-10 cursor-pointer rounded-md px-2 py-0.5 transition-colors duration-150",
                      item.horizon === h ? "text-slate-700" : "text-slate-500",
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
                onChange={(s) => itemOps.onChangeSize(item.id, s)}
              />
            )}
          </div>

          {/* Due: a free-text label (SPEC#due), not a structured date. Click to
              edit; an empty value clears it. Read-only items just show the text. */}
          <div className="flex items-center gap-2 text-xs text-slate-400">
            Due
            {readOnly ? (
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
                {item.due || "—"}
              </span>
            ) : editingDue ? (
              <span className="relative inline-flex items-center">
                <input
                  // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the due chip
                  autoFocus
                  spellCheck={spellCheck}
                  value={dueDraft}
                  placeholder="e.g. next Fri"
                  onChange={(e) => setDueDraft(e.target.value)}
                  onBlur={commitDue}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing)
                      commitDue();
                    if (e.key === "Escape") setEditingDue(false);
                  }}
                  className="w-32 rounded border border-primary-300 py-0.5 pr-6 pl-1.5 text-xs text-slate-700 focus:outline-none"
                />
                {dueDraft && (
                  <button
                    type="button"
                    aria-label="Clear due"
                    // Keep focus on the input so its onBlur (commit) doesn't fire
                    // before the click clears the value.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={clearDue}
                    className="absolute right-1 flex items-center text-slate-400 transition-colors hover:text-slate-600"
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            ) : (
              <button
                type="button"
                onClick={startEditDue}
                className={[
                  "cursor-text rounded px-2 py-0.5 text-xs font-medium transition-colors hover:bg-slate-100",
                  item.due ? "text-slate-600" : "text-slate-400",
                ].join(" ")}
              >
                {item.due || "Add due…"}
              </button>
            )}
          </div>
        </div>

        {/* Description: supplementary info, borderless and muted — not a
            labelled section. Sits below the controls. A subtle hover background
            hints it's editable (Notes, being an obvious document body, doesn't
            need the cue). */}
        <MarkdownEditor
          key={`description-${item.id}`}
          value={item.description}
          editable={!readOnly}
          onChange={(md) => noteOps.onChangeDescription(item.id, md)}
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

        {/* Created/Updated on its own muted line — the title band's last line. */}
        <div className="text-right text-xs text-slate-400">
          Created {formatDate(item.createdAt)} · Updated{" "}
          {formatDate(item.updatedAt)}
        </div>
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
                      c.status === "done" || c.status === "dropped"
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
                  // parent (SPEC#sub-todos), matching the board's nested-child pill.
                  showHorizonPill={c.horizon !== item.horizon}
                  onOpen={onOpen}
                  onRename={itemOps.onRename}
                  onToggleDone={itemOps.onToggleDone}
                  onChangeStatus={itemOps.onChangeStatus}
                  onChangeHorizon={itemOps.onChangeHorizon}
                  onChangeSize={itemOps.onChangeSize}
                  onToggleStar={itemOps.onToggleStar}
                  onDelete={itemOps.onDelete}
                  onPromote={onPromote}
                />
              ))}
            </div>
          )}
          {/* Inline add field — top-level items only: a subitem cannot have its
              own subitems (SPEC#sub-todos), and archived items are read-only. */}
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
            onChange={(md) => noteOps.onChangeNotes(item.id, md)}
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
        count={item.logs.filter(isCommentEntry).length}
        resetKey={item.id}
        subPaneHeight={subPaneHeight}
        onResizeSubPane={onResizeSubPane}
        collapsed={subPaneCollapsed}
        onToggleCollapsed={toggleBottom}
        active={commentsActive}
        composer={
          // Pinned composer. Reuses the activity-log Composer so comment entry
          // matches the timeline: Enter sends, Shift+Enter inserts a newline.
          // Keyed per item so switching items resets the draft. Omitted when
          // the item is read-only (archived).
          readOnly ? undefined : (
            <Composer
              key={`comment-composer-${item.id}`}
              onSend={commentOps.onAddComment}
              onArrowUpAtTop={onComposerArrowUp}
              onFocus={onComposerFocus}
              placeholder="Add a comment…  (Enter to send)"
            />
          )
        }
      >
        <CommentList
          logs={item.logs}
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
  const spellCheck = useSpellCheck();
  const [draft, setDraft] = useState("");
  const commit = () => {
    const text = draft.trim();
    if (text) onAdd(parentId, text);
    setDraft("");
  };
  return (
    <textarea
      rows={1}
      spellCheck={spellCheck}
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
