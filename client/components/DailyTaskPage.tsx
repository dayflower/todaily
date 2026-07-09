import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { usePaneLayout } from "../contexts/PaneLayoutContext";
import type { CommentOps } from "../domain/comments";
import type { DailyTask } from "../domain/types";
import { isMac } from "../lib/platform";
import { formatDate } from "../lib/visuals";
import { type CommentPaneProps, CommentsRegion } from "./CommentsRegion";
import { CopyButton } from "./CopyButton";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { DoneCheckbox } from "./DoneCheckbox";
import { MarkdownEditor } from "./MarkdownEditor";
import { StarButton } from "./StarButton";
import { TagInput } from "./TagInput";

interface Props {
  /** The dailyTask being viewed, or null while loading / once it no longer exists
   *  (dailyTasks are day-scoped — at end-of-day they leave the list for the vault). */
  dailyTask: DailyTask | null;
  onBack: () => void;
  /** Persist the edited notes body (App debounces the write through the store). */
  onChangeNotes: (id: string, md: string) => void;
  /** Toggle the daily task's completion (done). */
  onToggleDone: (id: string) => void;
  /** Toggle the daily task's importance (star). */
  onToggleStar: (id: string) => void;
  /** Promote this daily task into a Todo item (App confirms + opens the new item). */
  onPromote: (id: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
  /** The Comments-pane callback bundle, pre-bound to this dailyTask by App. */
  commentOps: CommentOps;
  /** The comment-pane state + callbacks App shares across note surfaces. */
  commentPane: CommentPaneProps;
}

// A fixed (non-scrolling) top bar: the back button, a splitter, and a small
// "Daily task notes" label that names the page (the body below it scrolls). Shared
// by both the loaded and the "no longer in today's list" states.
function Header({
  onBack,
  dailyTasksVisible,
  onToggleDailyTasks,
}: {
  onBack: () => void;
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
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
        Daily task notes
      </span>
      <DailyTasksToggle
        visible={dailyTasksVisible}
        onToggle={onToggleDailyTasks}
        className="ml-auto"
      />
    </div>
  );
}

// Full-page dailyTask notes view (Notion-style): a fixed "Daily task notes" header, a
// borderless long-form Markdown body (the `notes` field), and a Slack-style
// Comments pane pinned at the bottom — three vertical panes, only the body
// scrolls. Opened from a daily-tasks list link (`#/daily-task/:id`).
export function DailyTaskPage({
  dailyTask,
  onBack,
  onChangeNotes,
  onToggleDone,
  onToggleStar,
  onPromote,
  onAddTag,
  onRemoveTag,
  commentOps,
  commentPane,
}: Props) {
  const { dailyTasksVisible, toggleDailyTasks } = usePaneLayout();
  if (!dailyTask) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <Header
          onBack={onBack}
          dailyTasksVisible={dailyTasksVisible}
          onToggleDailyTasks={toggleDailyTasks}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <p className="text-sm text-slate-400">
            This dailyTask is no longer in today's list. Its notes were exported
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
        dailyTasksVisible={dailyTasksVisible}
        onToggleDailyTasks={toggleDailyTasks}
      />

      {/* Fixed title + tags + meta — stay put with the header while the notes
          scroll. Title (left, single-line truncated) with the copy action
          right-aligned, then the tags, then Created/Updated on its own muted
          line below (which doubles as a spacer before the notes). */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-1">
        <StarButton
          on={dailyTask.starred}
          onToggle={() => onToggleStar(dailyTask.id)}
        />
        {/* checkbox: quick done toggle, mirroring DetailTitleBand */}
        <DoneCheckbox
          done={dailyTask.done}
          onToggle={() => onToggleDone(dailyTask.id)}
        />
        <h1
          title={dailyTask.title}
          className="flex-1 truncate text-2xl font-semibold text-slate-800"
        >
          {dailyTask.title}
        </h1>
        <button
          type="button"
          onClick={() => onPromote(dailyTask.id)}
          className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-primary-600"
        >
          <ArrowUpRight size={14} />
          Promote to Todo
        </button>
        <CopyButton getMarkdown={() => dailyTask.notes} />
      </div>
      <TagInput
        tags={dailyTask.tags}
        onAdd={(t) => onAddTag(dailyTask.id, t)}
        onRemove={(t) => onRemoveTag(dailyTask.id, t)}
        className="flex shrink-0 flex-wrap items-center gap-1.5 px-6 pt-2 pb-1"
      />
      <div className="shrink-0 border-b border-slate-200 px-6 pt-2 pb-3 text-right text-xs text-slate-400">
        Created {formatDate(dailyTask.createdAt)} · Updated{" "}
        {formatDate(dailyTask.updatedAt)}
      </div>

      {/* Body: the notes editor — the only scrolling pane, between the fixed
          title above and the fixed Comments pane below. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-6">
        {/* Notes as the page body — a borderless, document-style editor
            (Notion-like) rather than a labelled textarea box. */}
        <MarkdownEditor
          // Remount when switching dailyTasks so the editor re-controls cleanly.
          key={`notes-${dailyTask.id}`}
          value={dailyTask.notes}
          onChange={(md) => onChangeNotes(dailyTask.id, md)}
          placeholder="Write the notes…"
          minHeight="12rem"
          bordered={false}
          textClassName="text-base text-slate-700"
          // Opening a daily task lands the cursor in its notes, ready to type (the
          // editor remounts per dailyTask via its `key`, so this fires once per
          // open, not on every keystroke).
          autoFocus
          // A longer debounce: each onChange persists the whole field.
          onChangeDebounceMs={600}
        />
      </div>

      {/* Bottom Comments pane — shared across the item / dailyTask / wiki note
          surfaces (see CommentsRegion). */}
      <CommentsRegion
        {...commentPane}
        logs={dailyTask.logs}
        commentOps={commentOps}
        resetKey={dailyTask.id}
        composerKey={`dailyTask-comment-composer-${dailyTask.id}`}
      />
    </div>
  );
}
