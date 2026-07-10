import { ArrowLeft, RotateCcw } from "lucide-react";
import { usePaneLayout } from "../contexts/PaneLayoutContext";
import type { CommentOps } from "../domain/comments";
import type { Horizon, ItemOps, NoteOps, TodoItem } from "../domain/types";
import { isMac } from "../lib/platform";
import { type CommentPaneProps, CommentsRegion } from "./CommentsRegion";
import { CopyButton } from "./CopyButton";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { DetailSubitems } from "./DetailSubitems";
import { DetailTitleBand } from "./DetailTitleBand";
import { MarkdownEditor } from "./MarkdownEditor";

interface Props {
  item: TodoItem;
  parent: TodoItem | null;
  subItems: TodoItem[];
  /** Valid re-parent targets for this item (top-level items, self excluded) —
   *  feeds the title band's parent picker (SPEC#sub-todos). */
  parentCandidates: TodoItem[];
  // Add subitem(s) from the inline field — text is parsed by `subitemDrafts`
  // (bare line → one inbox subitem; `- [ ]` checklist → bulk, flattened).
  onAddSubitem: (parentId: string, text: string) => void;
  // Reorder this item's subitems by drag (moves `dragId` to `targetId`'s slot
  // among its siblings) — wired into the Subitems list (SPEC#sub-todos).
  onReorderSubitems: (dragId: string, targetId: string) => void;
  // One-shot: sink this item's finished subitems to the bottom of the Subitems
  // list (open → done → dropped bands) — a bulk manual reorder (SPEC#sub-todos).
  onSortSubitemsDoneToBottom: (parentId: string) => void;
  // One-shot: raise this item's starred subitems to the top of the Subitems
  // list — the mirror of the sink-finished action (SPEC#sub-todos).
  onSortSubitemsStarredToTop: (parentId: string) => void;
  // Promote a subtask to a top-level item (clears `parentId`). Offered on a
  // subitem's own page (the breadcrumb row) and per-row in a parent's Subitems
  // list (SPEC#sub-todos).
  onPromote: (id: string) => void;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** Jump from the breadcrumb's root crumb to the board list this item lives on
   *  (its horizon, or the Archived view for a terminal-archived item). */
  onOpenHorizon: (h: Horizon) => void;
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
  /** The comment-pane state + callbacks App shares across note surfaces. */
  commentPane: CommentPaneProps;
}

// Full-page detail view (mirrors DailyTaskPage's fixed-header / scrolling-body /
// pinned-comments layout). The title band, Subitems list, and Comments are split
// into their own components; this shell wires the layout. The description, Notes,
// and Comments are real Lexical editors (Markdown round-trip) via MarkdownEditor.
export function DetailPage({
  item,
  parent,
  subItems,
  parentCandidates,
  onAddSubitem,
  onReorderSubitems,
  onSortSubitemsDoneToBottom,
  onSortSubitemsStarredToTop,
  onPromote,
  onBack,
  onOpen,
  onOpenHorizon,
  itemOps,
  noteOps,
  commentOps,
  onRestore,
  readOnly = false,
  commentPane,
}: Props) {
  const { dailyTasksVisible, toggleDailyTasks } = usePaneLayout();

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Fixed header bar (mirrors DailyTaskPage): back + splitter + label, with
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
          {/* Right cluster: Restore (archived items) + the DailyTasks toggle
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
              <DailyTasksToggle
                visible={dailyTasksVisible}
                onToggle={toggleDailyTasks}
              />
            )}
          </div>
        </div>
      )}

      <DetailTitleBand
        item={item}
        parent={parent}
        parentCandidates={parentCandidates}
        // An item with subitems of its own can't be nested — sub-todos are
        // single-level (SPEC#sub-todos). The picker disables when this is false.
        canNest={subItems.length === 0}
        onOpen={onOpen}
        onOpenHorizon={onOpenHorizon}
        onBack={onBack}
        itemOps={itemOps}
        noteOps={noteOps}
        readOnly={readOnly}
      />

      {/* Scrolling body: the Subitems list, a divider, then the Notes as a
          borderless, document-style long-form body with no heading (mirrors the
          DailyTaskPage notes body). Only this region scrolls, between the fixed
          title band and the Comments pane. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {/* A subitem can't have its own subitems (SPEC#sub-todos), so the
            Subitems section is omitted entirely on a subitem's detail — along
            with the divider that would otherwise lead the Notes body. */}
        {item.parentId == null && (
          <>
            <DetailSubitems
              // Remount per item so the collapsed state is recomputed from the
              // new item's subitem count (expanded when it has any) instead of
              // carrying over the previously viewed item's state on navigation.
              key={item.id}
              item={item}
              subItems={subItems}
              onAddSubitem={onAddSubitem}
              onReorderSubitems={onReorderSubitems}
              onSortDoneToBottom={onSortSubitemsDoneToBottom}
              onSortStarredToTop={onSortSubitemsStarredToTop}
              onPromote={onPromote}
              onOpen={onOpen}
              itemOps={itemOps}
              readOnly={readOnly}
            />

            {/* Divider between the Subitems list and the Notes body — stands in
                for a "Notes" heading the user didn't want. Bleeds past the
                body's horizontal padding (`-mx-6`) to span the full pane
                width. */}
            <hr className="-mx-6 my-5 border-slate-200" />
          </>
        )}

        {/* Notes: the borderless, document-style long-form body (like the
            DailyTaskPage notes), headingless. The copy button floats at the
            top-right (absolutely positioned) rather than taking its own row, so
            the notes start right under the divider. */}
        {/* `data-detail-notes` marks the Notes editor as the focus target for
            the description's Cmd/Ctrl+Enter "finish" gesture (DetailTitleBand),
            which moves the caret down into the body. */}
        <div className="relative" data-detail-notes>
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

      {/* Bottom Comments pane — shared across the item / dailyTask / wiki note
          surfaces (see CommentsRegion). */}
      <CommentsRegion
        {...commentPane}
        logs={item.logs}
        commentOps={commentOps}
        resetKey={item.id}
        composerKey={`comment-composer-${item.id}`}
        readOnly={readOnly}
      />
    </div>
  );
}
