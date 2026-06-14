import {
  Captions,
  CaptionsOff,
  Check,
  ChevronDown,
  Copy,
  MessageCircleReply,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import {
  forwardRef,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ActivityLogEntry, CommentEntry, LogEntry } from "../domain/types";
import { formatTime } from "../lib/visuals";
import { Composer, type ComposerHandle } from "./Composer";
import { MarkdownEditor } from "./MarkdownEditor";
import { ResizeHandle } from "./ResizeHandle";
import { Tooltip } from "./Tooltip";

interface Props {
  timeline: LogEntry[];
  /** Open an item's detail page (system lines link to the item, SPEC §5.10). */
  onOpenItem: (id: string) => void;
  /** Open a meeting's notes page (a meeting-completion system line links here). */
  onOpenMeeting: (id: string) => void;
  /** Open a wiki page by name (a `wiki.created` system line links here, §6.7). */
  onOpenWiki: (name: string) => void;
  /** Send a composer draft (App runs the note-vs-task parse, §5.10). */
  onSend: (markdown: string) => void;
  /**
   * Create TODO item(s) from the composer draft (capture-mode toggle). When
   * provided the composer shows the TODO-capture toggle; omitted (e.g. the Notes
   * view's embedded log) means no capture mode.
   */
  onAddTodo?: (markdown: string) => void;
  /** Edit a user note (`store.editLog`). */
  onEditLog: (id: string, body: string) => void;
  /** Delete a user note (physical delete for the first cut, `store.removeLog`). */
  onRemoveLog: (id: string) => void;
  /** Add a one-level thread reply to a user note (`store.appendLogReply`). */
  onAddReply: (parentId: string, body: string) => void;
  /** Edit a note reply (`store.editLogReply`). */
  onEditReply: (parentId: string, replyId: string, body: string) => void;
  /** Delete a note reply (`store.removeLogReply`). */
  onRemoveReply: (parentId: string, replyId: string) => void;
  /**
   * The TODO board pane (SPEC §5.10), stacked in-flow above the log. The pinned
   * composer below stays exposed in every state. The board owns its own
   * height/scroll; TimelinePane just stacks it over the log scroll region.
   */
  board?: ReactNode;
  /**
   * Whether the board is showing a maximized lens (Kanban / Horizon / Archived,
   * not collapsed). When true the board takes the whole column and the log is
   * hidden — only the board and the composer remain.
   */
  boardMaximized?: boolean;
  /**
   * Expanded height (px) of the log region — the fixed-height Sub pane the
   * board (or the notes document) sits above. Set by the draggable boundary.
   * Ignored when `fill` is true (the log fills the column instead).
   */
  subPaneHeight?: number;
  /** Begins a drag of the board↔log (or notes↔log) boundary (from `useDragResize`). */
  onResizeSubPane?: (e: ReactPointerEvent) => void;
  /**
   * Let the log fill the remaining column height (flex-1) instead of taking the
   * fixed `subPaneHeight`. Used when the board above is collapsed to its handle —
   * there's no board body to hand the space to, so the log takes it all.
   */
  fill?: boolean;
  /**
   * What to render in the empty log region (timeline is empty). Defaults to the
   * plain "No activity yet."; App passes the working-day greeting here (PLAN-
   * WORKDAY §6) when the session is fresh or just after EOD.
   */
  emptyState?: ReactNode;
  /** Composer send/newline key assignment (settings, SPEC §5.10). */
  enterToSend?: boolean;
  /**
   * Collapse the activity region (timeline + composer) to just its "Activity"
   * header bar, handing the freed space to whatever is above (the board in Todo
   * mode, the notes document in Notes mode). When `onToggleCollapsed` is given
   * the header becomes a chevron toggle; without it the header is plain (the
   * pane never collapses). Mirrors the CommentsPane collapse on the doc pages.
   */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /**
   * Whether system "milestone" lines (item / meeting / wiki events) are shown
   * interleaved with the user's notes. A view preference owned by App; when
   * `onToggleSystemMessages` is given the Activity header shows an eye toggle
   * (App already filters them out of `timeline` when off — this just drives the
   * control's icon/tooltip). Omitting the handler hides the control.
   */
  showSystemMessages?: boolean;
  onToggleSystemMessages?: () => void;
  /**
   * Focus the composer on mount. The Todo view sets this so switching to it
   * lands the cursor in the composer (the capture surface) ready to type; the
   * Notes view's embedded log leaves it off so the notes body keeps focus.
   */
  autoFocusComposer?: boolean;
  // Keyboard cursor (PLAN-KEYBOARD Phase C): the cursored timeline entry id (user
  // OR system — both can hold the cursor). Both user and system lines draw the
  // focus ring.
  cursorId?: string | null;
  // Keyboard inline-edit trigger (Phase C): when this targets a *user* entry, it
  // enters edit mode (mirrors ItemRow's `initialEditing`). `e` on the timeline
  // cursor sets it; the bubble clears it via `onEditingDone` on commit/cancel.
  editingLogId?: string | null;
  onEditingLogDone?: () => void;
  // Composer ↑-at-first-line exit (PLAN-KEYBOARD feedback): forwarded to the
  // Composer so App can move the cursor up to the timeline's last entry.
  onComposerArrowUp?: () => void;
  // Composer focus (PLAN-KEYBOARD feedback): forwarded to the Composer so App can
  // leave the active cursor pane (its highlight clears) when focus lands here.
  onComposerFocus?: () => void;
  // Whether the timeline region is the active keyboard region — underlines the
  // "Activity" header to mark the focused pane (mirrors comments / meetings).
  active?: boolean;
}

// The Timeline pane (SPEC §3.7 / §5.10): a flat, chronological timeline
// (newest at the bottom, auto-scrolled) over one unified `LogEntry[]`
// (PLAN-UNIFIED-LOG §1) — user notes interleaved with system "milestone" lines,
// with the composer pinned at the bottom. User entries are editable/deletable
// bubbles; system entries are read-only and link (per `entry.link.kind`) to
// their item / meeting. The composer's `focus()` is forwarded (App wires the
// global quick-capture hotkey to it, SPEC §6.3).
export const TimelinePane = forwardRef<ComposerHandle, Props>(
  function TimelinePane(
    {
      timeline,
      onOpenItem,
      onOpenMeeting,
      onOpenWiki,
      onSend,
      onAddTodo,
      onEditLog,
      onRemoveLog,
      onAddReply,
      onEditReply,
      onRemoveReply,
      board,
      boardMaximized,
      subPaneHeight,
      onResizeSubPane,
      fill = false,
      emptyState,
      enterToSend,
      collapsed = false,
      onToggleCollapsed,
      showSystemMessages = true,
      onToggleSystemMessages,
      autoFocusComposer = false,
      cursorId,
      editingLogId,
      onEditingLogDone,
      onComposerArrowUp,
      onComposerFocus,
      active = false,
    },
    composerRef,
  ) {
    const scrollRef = useRef<HTMLDivElement>(null);

    // Auto-scroll to the newest entry whenever the timeline grows / changes, or
    // the pane is re-opened (the scroll node only exists while expanded).
    // `timeline` / `collapsed` are deliberate trigger deps (the body reads only
    // the DOM node).
    // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on each timeline change / re-open
    useEffect(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }, [timeline, collapsed]);

    // What the log region holds (independent of the collapse animation, which is
    // driven separately so the content can stay mounted and clip smoothly):
    //  - timeline: present unless a maximized lens (Kanban / Horizon / Archived)
    //    is filling the column, which hides it by design.
    //  - composer: always present — the capture surface stays exposed in List,
    //    Kanban, Horizon, and Notes alike.
    //  - header (the chevron toggle): the timeline's label when expanded, and the
    //    sole re-open affordance when collapsed — so it must survive into the
    //    maximized lenses (where there's no timeline) once collapsed.
    const hasTimeline = !boardMaximized;
    const showHeader = !boardMaximized || collapsed;
    // The board (or the notes document) above is the flex-1 filler, so the log is
    // a fixed-height pane below it — EXCEPT when `fill` (the board is collapsed to
    // its handle, leaving no filler above), where the log takes the column.
    const fixedHeight = hasTimeline && !fill;

    return (
      <section
        className={[
          "flex min-h-0 flex-col bg-slate-50",
          // Board mode: this section IS the Main pane (fills it), with the
          // board as its flex-1 child. Notes mode (no board): a content-sized
          // Sub pane below the notes document, with its own top border.
          board ? "flex-1" : "shrink-0 border-t border-slate-200",
        ].join(" ")}
      >
        {/* The board pane stacks above the log (in-flow), pushing it down rather
            than floating over it. It's the flex-1 filler, so collapsing the log
            below just hands it the freed height (it absorbs the change). */}
        {board}

        {/* Draggable board↔log (or notes↔log) boundary — only when the log is a
            fixed-height pane (a filling log has no boundary to drag, a collapsed
            one no height). Sits above the header, mirroring the CommentsPane. */}
        {fixedHeight && !collapsed && onResizeSubPane && (
          <ResizeHandle axis="y" onPointerDown={onResizeSubPane} />
        )}

        {showHeader && (
          // Section header — shown above the log region in every mode that
          // exposes the log (Todo board + Notes), so the two stay consistent.
          // When collapsible (Todo / Notes), it's a chevron toggle that hides
          // the timeline + composer below it (mirrors the CommentsPane). Collapsed,
          // it's the only thing the log region renders — the bar to re-open it.
          <header
            data-pane="sub"
            className={`shrink-0 border-b-2 bg-slate-50 px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400 transition-colors ${
              // Collapsed, this bar is all the log region renders — match the
              // bottom breathing room to the top; expanded, the timeline follows.
              collapsed ? "pb-2.5" : "pb-1.5"
            } ${
              // Underline while this is the active keyboard region — the focused-
              // pane cue (transparent otherwise so the height never shifts).
              active ? "border-primary-400" : "border-transparent"
            }`}
          >
            <div className="flex items-center justify-between">
              {onToggleCollapsed ? (
                <Tooltip label={collapsed ? "Show activity" : "Hide activity"}>
                  <button
                    type="button"
                    onClick={onToggleCollapsed}
                    aria-expanded={!collapsed}
                    // `uppercase`/`tracking-wide` live on the header, but a button
                    // doesn't inherit text-transform/letter-spacing — repeat them so
                    // the label renders "ACTIVITY" like the other panes' headers.
                    className="flex cursor-pointer items-center gap-1.5 uppercase tracking-wide hover:text-slate-600"
                  >
                    {/* One chevron that rotates between down (open) and right
                        (closed) so the toggle animates rather than swapping. */}
                    <ChevronDown
                      size={14}
                      className={`shrink-0 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}
                    />
                    Activity
                  </button>
                </Tooltip>
              ) : (
                <span>Activity</span>
              )}
              {/* System-message visibility toggle — hides/shows the read-only
                  milestone lines (item / meeting / wiki events) so the timeline
                  can read as a pure notes log. Hidden while the pane is collapsed
                  (nothing below to filter). */}
              {onToggleSystemMessages && !collapsed && (
                <Tooltip
                  label={
                    showSystemMessages
                      ? "Hide system messages"
                      : "Show system messages"
                  }
                >
                  <button
                    type="button"
                    onClick={onToggleSystemMessages}
                    aria-pressed={!showSystemMessages}
                    className="-my-1 flex cursor-pointer items-center rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                  >
                    {showSystemMessages ? (
                      <Captions size={14} />
                    ) : (
                      <CaptionsOff size={14} />
                    )}
                  </button>
                </Tooltip>
              )}
            </div>
          </header>
        )}

        {/* Collapsible body (timeline + composer). The content stays mounted and
            a grid row animates between 0fr (closed) and 1fr (open) — clipped by
            the overflow-hidden child — so the pane slides shut instead of
            snapping (mirrors the CommentsPane). Expanded, it's `subPaneHeight` tall
            (or fills the column when `fill`); the board above absorbs the change. */}
        <div
          // The log region (timeline list) is the Sub pane; the nested Composer
          // carries its own `data-pane="composer"`, so a click there still maps
          // to the composer, not the sub pane.
          data-pane="sub"
          className={[
            "grid transition-[grid-template-rows] duration-200 ease-out",
            fill && !collapsed ? "min-h-0 flex-1" : "shrink-0",
            collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
          ].join(" ")}
        >
          <div
            // `inert` while closed: the content stays mounted (to animate) but
            // drops out of tab order and pointer interaction.
            inert={collapsed || undefined}
            className={`min-h-0 overflow-hidden transition-opacity duration-200 ${
              collapsed ? "opacity-0" : "opacity-100"
            }`}
          >
            <div
              className="flex min-h-0 flex-col"
              // Fixed-height pane (List / Notes) → the draggable height; filling
              // (board collapsed) → 100% of the flex-1 row; a maximized lens has
              // no timeline, so the composer just sizes itself (auto).
              style={
                fixedHeight
                  ? { height: subPaneHeight }
                  : fill
                    ? { height: "100%" }
                    : undefined
              }
            >
              {hasTimeline && (
                <div className="relative min-h-0 flex-1">
                  <div
                    ref={scrollRef}
                    className="absolute inset-0 overflow-y-auto px-2 py-2"
                  >
                    {timeline.length === 0 ? (
                      (emptyState ?? (
                        <div className="grid h-full place-items-center text-slate-400">
                          <p className="text-sm">No activity yet.</p>
                        </div>
                      ))
                    ) : (
                      // Bottom-aligned (Slack-style): a short timeline sits just above
                      // the composer; once it overflows the region it scrolls normally.
                      <ul className="flex min-h-full flex-col justify-end space-y-0.5">
                        {timeline.map((entry, i) => {
                          // Collapse the time gutter when this entry shares its minute
                          // with the one above it, so a burst of activity reads as a
                          // single block instead of repeating the same HH:MM.
                          const showTime =
                            i === 0 ||
                            formatTime(entry.createdAt) !==
                              formatTime(timeline[i - 1].createdAt);
                          if (entry.kind === "activity") {
                            return (
                              <LogBubble
                                key={`user-${entry.id}`}
                                entry={entry}
                                showTime={showTime}
                                onEdit={onEditLog}
                                onRemove={onRemoveLog}
                                onAddReply={onAddReply}
                                onEditReply={onEditReply}
                                onRemoveReply={onRemoveReply}
                                cursorId={cursorId}
                                editingId={editingLogId}
                                onForceEditDone={onEditingLogDone}
                              />
                            );
                          }
                          // System message lines (item milestones + meeting completions):
                          // read-only, italic, linking via `entry.link.kind` to the item
                          // / meeting page. A null link is not clickable (subject gone).
                          const link = entry.link;
                          const onClick = !link
                            ? undefined
                            : link.kind === "meeting"
                              ? () => onOpenMeeting(link.id)
                              : link.kind === "wiki"
                                ? () => onOpenWiki(link.id)
                                : () => onOpenItem(link.id);
                          // Merge a run of consecutive system lines into one gray
                          // block: `space-y-0.5` puts the inter-row gap on each item's
                          // margin-bottom (a white seam), so drop it (`mb-0`) when the
                          // next line is also a system entry. The per-line breathing
                          // room then comes from padding (`py-1.25`) inside the gray,
                          // so the block stays continuous with no seam.
                          const nextIsSystem =
                            i < timeline.length - 1 &&
                            timeline[i + 1].kind === "system";
                          return (
                            <li
                              key={`system-${entry.id}`}
                              data-log-cursor-id={entry.id}
                              className={`flex items-baseline gap-2 px-2 py-1.25 text-sm ${
                                entry.id === cursorId
                                  ? "bg-primary-50/60 ring-1 ring-primary-300"
                                  : "bg-slate-100/70 hover:bg-slate-200/70"
                              } ${nextIsSystem ? "mb-0" : ""}`}
                            >
                              <TimeGutter
                                at={entry.createdAt}
                                show={showTime}
                              />
                              {onClick ? (
                                <button
                                  type="button"
                                  onClick={onClick}
                                  className="min-w-0 cursor-pointer truncate text-left text-slate-500 italic hover:text-slate-700 hover:underline"
                                  title={
                                    entry.link?.kind === "meeting"
                                      ? "Open meeting"
                                      : entry.link?.kind === "wiki"
                                        ? "Open wiki page"
                                        : "Open item"
                                  }
                                >
                                  {entry.message}
                                </button>
                              ) : (
                                <span className="min-w-0 truncate text-slate-500 italic">
                                  {entry.message}
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              )}
              {/* Pinned composer — the capture surface (List / Kanban / Horizon
                  / Notes). It stays mounted while collapsed (clipped by the grid
                  above) so the pane can animate shut around it. */}
              <Composer
                ref={composerRef}
                onSend={onSend}
                todoCapture={!!onAddTodo}
                onAddTodo={onAddTodo}
                enterToSend={enterToSend}
                autoFocus={autoFocusComposer}
                onArrowUpAtTop={onComposerArrowUp}
                onFocus={onComposerFocus}
              />
            </div>
          </div>
        </div>
      </section>
    );
  },
);

// Fixed-width time gutter shared by note and event lines. Renders blank (but
// keeps its width) when `show` is false, so consecutive same-minute entries
// align without repeating the timestamp.
function TimeGutter({
  at,
  show,
  className = "",
}: {
  at: string;
  show: boolean;
  className?: string;
}) {
  return (
    <time
      className={`w-10 shrink-0 text-right text-xs text-slate-400 tabular-nums ${className}`}
    >
      {show ? formatTime(at) : ""}
    </time>
  );
}

interface LogBubbleProps {
  entry: ActivityLogEntry;
  showTime: boolean;
  onEdit: (id: string, body: string) => void;
  onRemove: (id: string) => void;
  onAddReply: (parentId: string, body: string) => void;
  onEditReply: (parentId: string, replyId: string, body: string) => void;
  onRemoveReply: (parentId: string, replyId: string) => void;
  // Keyboard cursor (PLAN-KEYBOARD Phase C): the timeline cursor / edit-target
  // ids (raw, not booleans) so the bubble can ring the note OR one of its
  // replies, and enter edit mode on whichever the `e` key targeted. Each reply
  // is its own focus stop, so the ring sits on the note line or a single reply
  // line — never the whole thread.
  cursorId?: string | null;
  editingId?: string | null;
  onForceEditDone?: () => void;
}

// A user note rendered as a dense, Slack-style line: a fixed time gutter, the
// note text (read-only Markdown, no box), and hover-revealed copy/edit/delete/
// reply actions. Editing swaps the line for an inline bordered editor seeded with
// the body (the remount-to-clear pattern, SPEC §5.5). One-level thread replies
// (SPEC §3.7) hang indented below the note, with a pinned reply editor when the
// thread is open.
function LogBubble({
  entry,
  showTime,
  onEdit,
  onRemove,
  onAddReply,
  onEditReply,
  onRemoveReply,
  cursorId,
  editingId,
  onForceEditDone,
}: LogBubbleProps) {
  const isCursor = entry.id === cursorId;
  const forceEditing = editingId === entry.id;
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [replying, setReplying] = useState(false);
  // Latest edited Markdown (kept in a ref so Save reads it without a stale
  // closure). Seeded from the entry body each time editing starts.
  const draftRef = useRef(entry.body);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const replies = entry.replies ?? [];

  const startEdit = () => {
    draftRef.current = entry.body;
    setEditing(true);
  };
  // Clearing edit mode also tells the parent to drop its keyboard-edit target,
  // so a later `e` on the same entry re-triggers (mirrors ItemRow's finishEdit).
  const finishEdit = () => {
    setEditing(false);
    onForceEditDone?.();
  };

  // Enter edit mode when `forceEditing` flips false→true on a mounted bubble —
  // the `e` keyboard rename path (mirrors ItemRow). The ref guards re-runs from
  // unrelated prop changes (e.g. a reconciled body).
  const wasForceEditing = useRef(forceEditing ?? false);
  useEffect(() => {
    if (forceEditing && !wasForceEditing.current) {
      draftRef.current = entry.body;
      setEditing(true);
    }
    wasForceEditing.current = forceEditing ?? false;
  }, [forceEditing, entry.body]);

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(entry.body);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied/unavailable — leave icon unchanged.
    }
  };

  const save = () => {
    const body = draftRef.current.trim();
    // Empty edit deletes the note (Slack-style); otherwise persist the change.
    if (body === "") onRemove(entry.id);
    else if (body !== entry.body) onEdit(entry.id, body);
    finishEdit();
  };

  // The note row — the editor when editing, else the read-only line with its
  // hover actions. Wrapped (with the thread below) in one `<li>` per entry.
  const noteRow = editing ? (
    <div className="flex items-start gap-2 px-2 py-1">
      <TimeGutter at={entry.createdAt} show={showTime} className="pt-1.5" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <MarkdownEditor
          key={`edit-${entry.id}`}
          value={entry.body}
          onChange={(md) => {
            draftRef.current = md;
          }}
          onChangeDebounceMs={0}
          // Keyboard rename (`e`) opens this editor without a pointer, so land
          // the cursor inside it ready to type.
          autoFocus
          placeholder="Edit note…"
          minHeight="2rem"
          textClassName="text-base text-slate-700"
        />
        <div className="flex gap-1.5 text-xs">
          <button
            type="button"
            onClick={save}
            className="flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1 text-white hover:bg-primary-700"
          >
            <Check size={13} /> Save
          </button>
          <button
            type="button"
            onClick={finishEdit}
            className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-slate-500 hover:bg-slate-200"
          >
            <X size={13} /> Cancel
          </button>
        </div>
      </div>
    </div>
  ) : (
    <div
      className={`group flex items-baseline gap-2 rounded px-2 py-0.5 ${
        isCursor
          ? "bg-primary-50/40 ring-1 ring-primary-300"
          : "hover:bg-slate-100"
      }`}
    >
      <TimeGutter at={entry.createdAt} show={showTime} />
      <div className="min-w-0 flex-1">
        <MarkdownEditor
          key={`view-${entry.id}-${entry.editedAt ?? ""}`}
          value={entry.body}
          editable={false}
          bordered={false}
          minHeight="0"
          textClassName="text-base text-slate-700"
        />
      </div>
      {entry.editedAt && (
        <span className="shrink-0 text-xs text-slate-300 italic">edited</span>
      )}
      <span
        className={`mt-1 shrink-0 flex gap-0.5 self-start transition-opacity ${
          isCursor ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      >
        <Tooltip label="Reply to note">
          <button
            type="button"
            onClick={() => setReplying(true)}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <MessageCircleReply size={12} />
          </button>
        </Tooltip>
        <Tooltip label="Copy note">
          <button
            type="button"
            onClick={copyBody}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </Tooltip>
        <Tooltip label="Edit note">
          <button
            type="button"
            onClick={startEdit}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <Pencil size={12} />
          </button>
        </Tooltip>
        <Tooltip label="Delete note">
          <button
            type="button"
            onClick={() => onRemove(entry.id)}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-600"
          >
            <Trash2 size={12} />
          </button>
        </Tooltip>
      </span>
    </div>
  );

  return (
    <li data-log-cursor-id={entry.id}>
      {noteRow}
      {(replies.length > 0 || replying) && (
        // The thread: replies indented under the note (past the time gutter)
        // with a thin rail, plus the reply editor when open.
        <div className="ml-12 border-l-2 border-slate-200 pl-1.5">
          {replies.length > 0 && (
            <ul className="space-y-0.5">
              {replies.map((reply, i) => (
                <ReplyLine
                  key={reply.id}
                  reply={reply}
                  // Collapse the timestamp when this reply shares its minute with
                  // the one above it (mirrors the main timeline).
                  showTime={
                    i === 0 ||
                    formatTime(reply.createdAt) !==
                      formatTime(replies[i - 1].createdAt)
                  }
                  onEdit={(body) => onEditReply(entry.id, reply.id, body)}
                  onRemove={() => onRemoveReply(entry.id, reply.id)}
                  isCursor={reply.id === cursorId}
                  forceEditing={editingId === reply.id}
                  onForceEditDone={onForceEditDone}
                />
              ))}
            </ul>
          )}
          {replying && (
            <ReplyComposer
              onSend={(body) => onAddReply(entry.id, body)}
              onExit={() => setReplying(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

interface ReplyLineProps {
  reply: CommentEntry;
  /** Hide the timestamp when this reply shares its minute with the one above. */
  showTime: boolean;
  onEdit: (body: string) => void;
  onRemove: () => void;
  // Keyboard cursor: each reply is its own focus stop, so draw the ring here
  // and enter edit mode when `forceEditing` flips true (the `e` key), mirroring
  // the note bubble.
  isCursor?: boolean;
  forceEditing?: boolean;
  onForceEditDone?: () => void;
}

// One thread reply under a note: the same dense, borderless Slack line as a note
// (smaller text), with hover-revealed copy/edit/delete. Editing swaps in an inline
// editor; an empty save deletes the reply (mirrors the note bubble).
function ReplyLine({
  reply,
  showTime,
  onEdit,
  onRemove,
  isCursor,
  forceEditing,
  onForceEditDone,
}: ReplyLineProps) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const draftRef = useRef(reply.body);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const startEdit = () => {
    draftRef.current = reply.body;
    setEditing(true);
  };
  // Clearing edit mode drops the parent's keyboard-edit target so a later `e`
  // on the same reply re-triggers (mirrors LogBubble's finishEdit).
  const finishEdit = () => {
    setEditing(false);
    onForceEditDone?.();
  };

  // Enter edit mode when `forceEditing` flips false→true on a mounted reply —
  // the `e` keyboard edit path (mirrors LogBubble). The ref guards re-runs from
  // unrelated prop changes.
  const wasForceEditing = useRef(forceEditing ?? false);
  useEffect(() => {
    if (forceEditing && !wasForceEditing.current) {
      draftRef.current = reply.body;
      setEditing(true);
    }
    wasForceEditing.current = forceEditing ?? false;
  }, [forceEditing, reply.body]);

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(reply.body);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied/unavailable — leave icon unchanged.
    }
  };

  const save = () => {
    const body = draftRef.current.trim();
    if (body === "") onRemove();
    else if (body !== reply.body) onEdit(body);
    finishEdit();
  };

  if (editing) {
    return (
      <li
        data-log-cursor-id={reply.id}
        className="flex items-start gap-2 px-2 py-1"
      >
        <TimeGutter at={reply.createdAt} show={showTime} className="pt-1.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <MarkdownEditor
            key={`reply-edit-${reply.id}`}
            value={reply.body}
            onChange={(md) => {
              draftRef.current = md;
            }}
            onChangeDebounceMs={0}
            // Keyboard edit (`e`) opens this editor without a pointer, so land
            // the cursor inside it ready to type (mirrors the note bubble).
            autoFocus
            placeholder="Edit reply…"
            minHeight="2rem"
            textClassName="text-base text-slate-700"
          />
          <div className="flex gap-1.5 text-xs">
            <button
              type="button"
              onClick={save}
              className="flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1 text-white hover:bg-primary-700"
            >
              <Check size={13} /> Save
            </button>
            <button
              type="button"
              onClick={finishEdit}
              className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-slate-500 hover:bg-slate-200"
            >
              <X size={13} /> Cancel
            </button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li
      data-log-cursor-id={reply.id}
      className={`group/reply flex items-baseline gap-2 rounded px-2 py-0.5 ${
        isCursor
          ? "bg-primary-50/40 ring-1 ring-primary-300"
          : "hover:bg-slate-100"
      }`}
    >
      <TimeGutter at={reply.createdAt} show={showTime} />
      <div className="min-w-0 flex-1">
        <MarkdownEditor
          key={`reply-view-${reply.id}`}
          value={reply.body}
          editable={false}
          bordered={false}
          minHeight="0"
          textClassName="text-base text-slate-700"
        />
      </div>
      <span
        className={`mt-1 shrink-0 flex gap-0.5 self-start transition-opacity ${
          isCursor ? "opacity-100" : "opacity-0 group-hover/reply:opacity-100"
        }`}
      >
        <Tooltip label="Copy reply">
          <button
            type="button"
            onClick={copyBody}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </Tooltip>
        <Tooltip label="Edit reply">
          <button
            type="button"
            onClick={startEdit}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <Pencil size={12} />
          </button>
        </Tooltip>
        <Tooltip label="Delete reply">
          <button
            type="button"
            onClick={onRemove}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-600"
          >
            <Trash2 size={12} />
          </button>
        </Tooltip>
      </span>
    </li>
  );
}

// The inline editor for a new reply, pinned under the thread — chat-style, no
// buttons: Shift+Enter sends and keeps the thread open (the editor remounts empty
// for the next reply), while plain Enter inserts a newline so a reply can hold
// multi-line prose / Markdown lists. Escape exits; losing focus (clicking away)
// also exits. Auto-focused on open; each send bumps `editorKey` to remount empty,
// and the new editor's AutoFocus refocuses it — the transient blur during that
// remount is filtered out by the `contains` check below.
function ReplyComposer({
  onSend,
  onExit,
}: {
  onSend: (body: string) => void;
  onExit: () => void;
}) {
  const draftRef = useRef("");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [editorKey, setEditorKey] = useState(0);

  const send = () => {
    const body = draftRef.current.trim();
    if (body === "") return; // empty Enter: nothing to send, stay open
    onSend(body);
    draftRef.current = "";
    setEditorKey((k) => k + 1); // remount empty for the next reply
  };

  return (
    <div
      ref={wrapperRef}
      className="px-2 py-1"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onExit();
        }
      }}
      onBlur={() => {
        // Exit when focus leaves the composer for good — but not on the brief
        // blur while a send remounts the editor (AutoFocus lands back inside).
        setTimeout(() => {
          const el = wrapperRef.current;
          if (el && !el.contains(document.activeElement)) onExit();
        }, 0);
      }}
    >
      <MarkdownEditor
        key={editorKey}
        value=""
        onChange={(md) => {
          draftRef.current = md;
        }}
        onEnter={(event) => {
          // Shift+Enter sends; plain Enter inserts a newline (so a reply can
          // hold multi-line prose / a `- ` list).
          if (!event?.shiftKey) return false;
          event?.preventDefault();
          send();
          return true;
        }}
        onChangeDebounceMs={0}
        autoFocus
        placeholder="Reply…  (Shift+Enter to send, Esc to close)"
        minHeight="2rem"
        textClassName="text-sm text-slate-700"
      />
    </div>
  );
}
