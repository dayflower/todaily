import {
  forwardRef,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { usePaneLayout } from "../contexts/PaneLayoutContext";
import type { LogEntry } from "../domain/types";
import { isMac } from "../lib/platform";
import type { ComposerKeyPair } from "../store/types";
import type { ComposerHandle } from "./Composer";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { MarkdownEditor } from "./MarkdownEditor";
import { TimelinePane } from "./TimelinePane";

interface Props {
  /** The day's free-form Markdown document. */
  value: string;
  /** Debounced autosave of the edited body (App round-trips to the store). */
  onChange: (body: string) => void;
  // The Timeline pane shown at the bottom (mirrors the Daily task notes page's
  // Comments pane) — same props/handlers as the Todo-mode TimelinePane.
  timeline: LogEntry[];
  /** System-message visibility + toggle, forwarded to the embedded TimelinePane. */
  showSystemMessages?: boolean;
  onToggleSystemMessages?: () => void;
  onOpenItem: (id: string) => void;
  onOpenDailyTask: (id: string) => void;
  onOpenWiki: (name: string) => void;
  onSend: (markdown: string) => void;
  onEditLog: (id: string, body: string) => void;
  onRemoveLog: (id: string) => void;
  onSetLogImportant: (id: string, important: boolean) => void;
  onSetReplyImportant: (
    parentId: string,
    replyId: string,
    important: boolean,
  ) => void;
  onAddReply: (parentId: string, body: string) => void;
  onEditReply: (parentId: string, replyId: string, body: string) => void;
  onRemoveReply: (parentId: string, replyId: string) => void;
  /** Forwarded to the embedded TimelinePane's empty state. */
  emptyState?: ReactNode;
  /** Composer send/newline key assignment (settings, SPEC#timeline). */
  composerKeys?: ComposerKeyPair;
  /** Height (px) of the Timeline pane, set by the draggable boundary. */
  subPaneHeight: number;
  /** Begins a Sub pane drag (from `useDragResize`). */
  onResizeSubPane: (e: ReactPointerEvent) => void;
  // Keyboard timeline cursor — forwarded to the embedded
  // TimelinePane so the Notes-mode log is cursor-navigable too.
  logCursorId?: string | null;
  // Click-to-focus for the embedded log — moves the timeline cursor onto the
  // clicked line (forwarded to TimelinePane's `onCursorTo`).
  onLogCursorTo?: (id: string) => void;
  // Whether the timeline region is active — underlines the embedded log's header.
  logActive?: boolean;
  editingLogId?: string | null;
  onEditingLogDone?: () => void;
  replyingLogId?: string | null;
  onReplyingLogDone?: () => void;
  onComposerArrowUp?: () => void;
  onComposerFocus?: () => void;
}

// Local YYYY-MM-DD for the page title (display-only). The notes are day-scoped,
// so the heading just names today the way an Obsidian daily note would.
function todayLabel(): string {
  const d = new Date();
  const y = d.getFullYear();
  const mo = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

// Full-page daily-notes view (Notion-style), modeled on DailyTaskPage: a fixed
// "Daily notes" header, today's date as the page title, a borderless long-form
// Markdown body, and — like DailyTaskPage's Comments pane — the activity log +
// composer pinned at the bottom. Shown in place of the bare activity log while
// Notes mode is selected on the Rail (the Rail toggle is the switcher, so no
// Back button). The composer ref is forwarded so the global quick-capture hotkey
// (SPEC#storage) keeps focusing it in Notes mode too.
export const DailyNotesPage = forwardRef<ComposerHandle, Props>(
  function DailyNotesPage(
    {
      value,
      onChange,
      timeline,
      showSystemMessages,
      onToggleSystemMessages,
      onOpenItem,
      onOpenDailyTask,
      onOpenWiki,
      onSend,
      onEditLog,
      onRemoveLog,
      onSetLogImportant,
      onSetReplyImportant,
      onAddReply,
      onEditReply,
      onRemoveReply,
      emptyState,
      composerKeys,
      subPaneHeight,
      onResizeSubPane,
      logCursorId,
      onLogCursorTo,
      logActive = false,
      editingLogId,
      onEditingLogDone,
      replyingLogId,
      onReplyingLogDone,
      onComposerArrowUp,
      onComposerFocus,
    },
    composerRef,
  ) {
    const {
      subPaneCollapsed,
      toggleBottom: onToggleActivity,
      dailyTasksVisible,
      toggleDailyTasks: onToggleDailyTasks,
    } = usePaneLayout();
    return (
      <div className="flex h-full min-h-0 flex-col">
        {/* Fixed (non-scrolling) header naming the page — mirrors DailyTaskPage.
            On macOS the label lives in the unified titlebar (see TitleBar), so
            this in-pane header is dropped there. */}
        {!isMac && (
          <div className="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 px-6">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Daily notes
            </span>
            <DailyTasksToggle
              visible={dailyTasksVisible}
              onToggle={onToggleDailyTasks}
              className="ml-auto"
            />
          </div>
        )}

        {/* Fixed title — today's date, like DailyTaskPage's dailyTask title. */}
        <h1 className="shrink-0 px-6 pt-6 pb-2 text-2xl font-semibold text-slate-800">
          {todayLabel()}
        </h1>

        {/* Body: the notes editor — the scrolling pane between the fixed title
            above and the fixed Timeline pane below. A borderless,
            document-style editor (Notion-like) rather than a labelled box. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          <MarkdownEditor
            value={value}
            onChange={onChange}
            bordered={false}
            minHeight="16rem"
            placeholder="Write up the day…"
            textClassName="text-base text-slate-700"
            // Switching to the Notes view lands the cursor in the body, ready
            // to type (the page mounts fresh on each switch, so this fires once
            // per open, not on every keystroke).
            autoFocus
            // A longer debounce: each onChange persists the whole field.
            onChangeDebounceMs={600}
          />
        </div>

        {/* Bottom Timeline pane: a fixed-height region reusing the Todo-mode
            TimelinePane (timeline + pinned composer, which renders its own
            "Activity" header, top border, draggable boundary, and collapse
            animation), mirroring DailyTaskPage's Comments pane. The composer ref is
            forwarded to it. Collapsing it (via the "Activity" header chevron)
            slides the pane shut, maximizing the notes above. */}
        <TimelinePane
          ref={composerRef}
          timeline={timeline}
          showSystemMessages={showSystemMessages}
          onToggleSystemMessages={onToggleSystemMessages}
          onOpenItem={onOpenItem}
          onOpenDailyTask={onOpenDailyTask}
          onOpenWiki={onOpenWiki}
          onSend={onSend}
          onEditLog={onEditLog}
          onRemoveLog={onRemoveLog}
          onSetLogImportant={onSetLogImportant}
          onSetReplyImportant={onSetReplyImportant}
          onAddReply={onAddReply}
          onEditReply={onEditReply}
          onRemoveReply={onRemoveReply}
          emptyState={emptyState}
          composerKeys={composerKeys}
          collapsed={subPaneCollapsed}
          onToggleCollapsed={onToggleActivity}
          subPaneHeight={subPaneHeight}
          onResizeSubPane={onResizeSubPane}
          cursorId={logCursorId}
          onCursorTo={onLogCursorTo}
          active={logActive}
          editingLogId={editingLogId}
          onEditingLogDone={onEditingLogDone}
          replyingLogId={replyingLogId}
          onReplyingLogDone={onReplyingLogDone}
          onComposerArrowUp={onComposerArrowUp}
          onComposerFocus={onComposerFocus}
        />
      </div>
    );
  },
);
