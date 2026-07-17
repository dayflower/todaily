import { Check, Copy, MessageCircleReply, Pencil, Star } from "lucide-react";
import type { ElementType } from "react";
import { useCallback, useRef, useState } from "react";
import { useReplySendKey } from "../contexts/ReplySendKeyContext";
import type { CommentEntry } from "../domain/types";
import { useCopyFeedback } from "../hooks/useCopyFeedback";
import { useEditMode } from "../hooks/useEditMode";
import { useSaveEditor } from "../hooks/useSaveEditor";
import { comboOf, composerKeyLabel } from "../lib/composerKeys";
import { isMac } from "../lib/platform";
import { formatTime } from "../lib/visuals";
import { InlineDeleteButton } from "./InlineDeleteButton";
import { MarkdownEditor } from "./MarkdownEditor";
import { ReplyComposer } from "./ReplyComposer";
import { TimeGutter } from "./TimeGutter";
import { Tooltip } from "./Tooltip";

// The shared thread surface behind every Comments pane (via CommentList) and the
// Timeline pane's user notes (LogBubble). One top-level entry rendered as a
// dense activity-log line — a fixed time gutter (full date on hover), borderless
// read-only Markdown, and hover-revealed reply / copy / edit / delete — over a
// one-level reply thread (SPEC#timeline). Keyboard cursor / edit-target ids drive
// the ring and the `e`-key editor; the host sets `cursorAttr` so its keyboard
// region (`[data-comment-cursor-id]` / `[data-log-cursor-id]`) can target lines.

// The minimal shape ThreadLine reads — the common subset of CommentEntry and
// ActivityLogEntry (replies are CommentEntry in both).
interface ThreadEntry {
  id: string;
  body: string;
  createdAt: string;
  editedAt?: string | null;
  // "Favorite" mark for later Markdown review (SPEC#timeline) — a ⭐ in the export.
  important?: boolean;
  replies?: CommentEntry[];
}

interface ThreadLineProps {
  entry: ThreadEntry;
  /** Hide the timestamp when this entry shares its minute with the one above. */
  showTime: boolean;
  /** The host noun, used for action labels: "comment" or "note". */
  noun: "comment" | "note";
  /** The cursor `data-*` attribute the host's keyboard region queries. */
  cursorAttr: "data-comment-cursor-id" | "data-log-cursor-id";
  /** Clicking a line moves the host's keyboard cursor onto it (entry OR reply). */
  onCursorTo?: (id: string) => void;
  /** Read-only surface (archived item detail) — hides every editing action. */
  readOnly?: boolean;
  /** The keyboard cursor id (an entry OR a reply); rings whichever it targets. */
  cursorId?: string | null;
  /** The `e`-key edit target (an entry OR a reply); opens that line's editor. */
  editingId?: string | null;
  /** Clear the keyboard edit target once an editor closes (commit / cancel). */
  onEditingDone?: () => void;
  /** The `r`-key reply target (a top-level entry id); opens that thread's composer. */
  replyingId?: string | null;
  /** Clear the keyboard reply target once the composer closes (exit / blur). */
  onReplyingDone?: () => void;
  onEdit: (body: string) => void;
  onRemove: () => void;
  /** Set the entry's "favorite" mark. Absent on read-only / per-item surfaces
   *  (Comments panes) — the action only renders when provided. */
  onSetImportant?: (important: boolean) => void;
  /** Set a reply's "favorite" mark. Same opt-in as `onSetImportant`. */
  onSetReplyImportant?: (replyId: string, important: boolean) => void;
  onAddReply: (body: string) => void;
  onEditReply: (replyId: string, body: string) => void;
  onRemoveReply: (replyId: string) => void;
}

export function ThreadLine({
  entry,
  showTime,
  noun,
  cursorAttr,
  onCursorTo,
  readOnly = false,
  cursorId = null,
  editingId = null,
  onEditingDone,
  replyingId = null,
  onReplyingDone,
  onEdit,
  onRemove,
  onSetImportant,
  onSetReplyImportant,
  onAddReply,
  onEditReply,
  onRemoveReply,
}: ThreadLineProps) {
  // Reply composer open state — a button click opens it directly, or the host's
  // `r` keyboard target opens it when `replyingId` flips to this entry's id
  // (mirrors the `e`-key editor via useEditMode's false→true guard).
  const { editing: replying, setEditing: setReplying } = useEditMode(
    replyingId === entry.id,
    () => {},
  );
  const closeReply = () => {
    setReplying(false);
    onReplyingDone?.();
  };
  const replies = entry.replies ?? [];

  return (
    <li {...{ [cursorAttr]: entry.id }}>
      <EntryRow
        entry={entry}
        showTime={showTime}
        noun={noun}
        variant="main"
        readOnly={readOnly}
        onCursorTo={onCursorTo}
        isCursor={entry.id === cursorId}
        forceEditing={editingId === entry.id}
        onEditingDone={onEditingDone}
        onEdit={onEdit}
        onRemove={onRemove}
        onSetImportant={onSetImportant}
        onReply={() => setReplying(true)}
      />
      {(replies.length > 0 || replying) && (
        // The thread: replies indented under the entry (past the time gutter)
        // with a thin rail, plus the reply editor when open.
        <div className="ml-12 border-l-2 border-slate-200 pl-1.5">
          {replies.length > 0 && (
            <ul className="space-y-0.5">
              {replies.map((reply, i) => (
                <EntryRow
                  key={reply.id}
                  entry={reply}
                  showTime={
                    i === 0 ||
                    formatTime(reply.createdAt) !==
                      formatTime(replies[i - 1].createdAt)
                  }
                  noun={noun}
                  variant="reply"
                  cursorAttr={cursorAttr}
                  readOnly={readOnly}
                  onCursorTo={onCursorTo}
                  isCursor={reply.id === cursorId}
                  forceEditing={editingId === reply.id}
                  onEditingDone={onEditingDone}
                  onEdit={(body) => onEditReply(reply.id, body)}
                  onRemove={() => onRemoveReply(reply.id)}
                  onSetImportant={
                    onSetReplyImportant
                      ? (important) => onSetReplyImportant(reply.id, important)
                      : undefined
                  }
                />
              ))}
            </ul>
          )}
          {replying && !readOnly && (
            <ReplyComposer
              onSend={(body) => onAddReply(body)}
              onExit={closeReply}
            />
          )}
        </div>
      )}
    </li>
  );
}

interface EntryRowProps {
  entry: ThreadEntry;
  showTime: boolean;
  noun: "comment" | "note";
  /** "main" wraps in a `<div>` (the thread `<li>` carries its cursor id);
   *  "reply" wraps in its own `<li>` carrying `cursorAttr`. */
  variant: "main" | "reply";
  /** The cursor attribute — required for the "reply" variant's `<li>`. */
  cursorAttr?: string;
  /** Clicking this line moves the host's keyboard cursor onto it. */
  onCursorTo?: (id: string) => void;
  readOnly: boolean;
  isCursor: boolean;
  forceEditing: boolean;
  onEditingDone?: () => void;
  onEdit: (body: string) => void;
  onRemove: () => void;
  /** Present → render the "favorite" star toggle + at-rest indicator. */
  onSetImportant?: (important: boolean) => void;
  /** Present (main entry only) → render the reply action. */
  onReply?: () => void;
}

// One line in a thread — the top-level entry or a reply. Shows the read-only
// Markdown line with hover actions, or an inline editor when editing; an empty
// save deletes the line (Slack-style). The main entry renders as a `<div>` (its
// cursor id sits on the enclosing thread `<li>`); a reply renders as its own
// `<li>` carrying the cursor id.
function EntryRow({
  entry,
  showTime,
  noun,
  variant,
  cursorAttr,
  onCursorTo,
  readOnly,
  isCursor,
  forceEditing,
  onEditingDone,
  onEdit,
  onRemove,
  onSetImportant,
  onReply,
}: EntryRowProps) {
  const { copied, copy } = useCopyFeedback();
  // Keeps this line's action bar visible while its delete confirm is armed, and
  // collapses the bar to just the red "Delete?" button (the other actions hide).
  const [deleteArmed, setDeleteArmed] = useState(false);
  // Latest edited Markdown (kept in a ref so Save reads it without a stale
  // closure). Seeded from the body each time editing starts.
  const draftRef = useRef(entry.body);
  // Enter edit mode when `forceEditing` flips false→true on a mounted line — the
  // `e` keyboard edit path (seeds the draft from the latest body).
  const { editing, setEditing } = useEditMode(forceEditing, () => {
    draftRef.current = entry.body;
  });

  const startEdit = () => {
    draftRef.current = entry.body;
    setEditing(true);
  };
  // Clearing edit mode also tells the host to drop its keyboard-edit target, so
  // a later `e` on the same line re-triggers.
  const finishEdit = () => {
    setEditing(false);
    onEditingDone?.();
  };

  // Empty edit deletes the line (Slack-style); otherwise persist the change.
  const { save } = useSaveEditor({
    original: entry.body,
    onSave: onEdit,
    onDelete: onRemove,
    onFinish: finishEdit,
  });

  // The edit editor commits on the same key as the inline reply/composer send
  // (matches the composer by default, SPEC#timeline): the send combo saves, any
  // other Enter combo inserts a newline. Reads the latest draft from the ref so
  // the 0ms-debounced editor has the current Markdown when the key fires.
  const sendKeys = useReplySendKey();
  const sendKeysId = sendKeys.send.join(",");
  const onEnter = useCallback(
    (event: KeyboardEvent | null) => {
      if (!sendKeysId.split(",").includes(comboOf(event))) return false;
      event?.preventDefault();
      save(draftRef.current);
      return true;
    },
    [sendKeysId, save],
  );

  const isReply = variant === "reply";
  const Wrapper: ElementType = isReply ? "li" : "div";
  const wrapperProps = isReply && cursorAttr ? { [cursorAttr]: entry.id } : {};
  // Reply lines scope their hover group so the parent entry's hover doesn't
  // reveal a reply's actions (and vice versa).
  const groupClass = isReply ? "group/reply" : "group";
  const hoverClass = isReply
    ? "group-hover/reply:opacity-100"
    : "group-hover:opacity-100";
  // "Copy comment" / "Copy note" for the main entry, "Copy reply" for a reply.
  const subject = isReply ? "reply" : noun;

  if (editing) {
    const sendLabel = sendKeys.send
      .map((k) => composerKeyLabel(k, isMac))
      .join(" / ");
    return (
      <Wrapper {...wrapperProps} className="flex items-start gap-2 px-2 py-1">
        <TimeGutter at={entry.createdAt} show={showTime} className="pt-1.5" />
        <div className="min-w-0 flex-1">
          {/* Slack-style edit box mirroring the Composer: editor over a thin
              control bar — the send key (or the Check button) saves, Esc cancels. */}
          <div
            className="rounded-lg border border-slate-200 focus-within:border-primary-300"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                finishEdit();
              }
            }}
          >
            <div className="px-3 pt-2 pb-1">
              <MarkdownEditor
                key={`edit-${entry.id}`}
                value={entry.body}
                onChange={(md) => {
                  draftRef.current = md;
                }}
                onEnter={onEnter}
                onChangeDebounceMs={0}
                autoFocus
                placeholder={`Edit ${subject}…`}
                minHeight="1.5rem"
                maxHeight="7.5rem"
                bordered={false}
                textClassName="text-base text-slate-700"
              />
            </div>
            <div className="flex items-center justify-between px-2 pb-1.5">
              <span className="select-none text-xs text-slate-400">
                {sendLabel} to save · Esc to cancel
              </span>
              <Tooltip label="Save">
                <button
                  type="button"
                  onClick={() => save(draftRef.current)}
                  className="cursor-pointer rounded p-1 text-primary-600 transition-colors hover:text-primary-700"
                >
                  <Check size={15} />
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </Wrapper>
    );
  }

  return (
    <Wrapper
      {...wrapperProps}
      // Clicking anywhere on the line moves the keyboard cursor here (its hover
      // action buttons still fire their own onClick — moving the cursor first is
      // harmless / desirable). The id attribute scrolls it into view on arrows.
      onClick={onCursorTo ? () => onCursorTo(entry.id) : undefined}
      className={`${groupClass} flex items-baseline gap-2 rounded px-2 py-0.5 ${
        isCursor
          ? "bg-primary-50/40 ring-1 ring-primary-300"
          : "hover:bg-slate-100"
      }`}
    >
      <TimeGutter at={entry.createdAt} show={showTime} />
      {/* At-rest "favorite" indicator: a chunky accent (theme primary) vertical
          bar drawn between the time gutter and the body when marked. `self-stretch`
          spans the whole entry, so it grows with a multi-line body. The slot is
          reserved (transparent) whenever the surface supports the mark, so a
          marked and an unmarked row keep their body text on the same column — the
          bar appears/disappears in place rather than shifting the text. The star
          itself only appears on hover (the toggle in the action bar); the bar is
          the only persistent cue (and reads as a ⭐ prefix in the export). */}
      {(onSetImportant || entry.important) && (
        <span
          aria-hidden
          className={`my-0.5 w-0.75 shrink-0 self-stretch rounded-full ${
            entry.important ? "bg-primary-400" : "bg-transparent"
          }`}
        />
      )}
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
      {!readOnly && (
        <span
          // Boxed to the body's first-line height (h-6) and centered, so the
          // hover actions sit on the line — not floating above it.
          className={`flex h-6 shrink-0 items-center gap-0.5 self-start transition-opacity ${
            isCursor || deleteArmed ? "opacity-100" : `opacity-0 ${hoverClass}`
          }`}
        >
          {/* "Favorite" toggle — filled star when marked. Only the action bar
              shows it (on hover / cursor); the persistent cue is the accent rule
              left of the body, so we don't keep a star on-screen at rest. */}
          {!deleteArmed && onSetImportant && (
            <Tooltip
              label={
                entry.important
                  ? `Unmark ${subject} as important`
                  : `Mark ${subject} as important`
              }
            >
              <button
                type="button"
                onClick={() => onSetImportant(!entry.important)}
                className={`cursor-pointer rounded p-0.5 ${
                  entry.important
                    ? "text-amber-400 hover:text-amber-500"
                    : "text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                }`}
              >
                <Star
                  size={12}
                  className={entry.important ? "fill-amber-400" : undefined}
                />
              </button>
            </Tooltip>
          )}
          {/* Arming the inline delete collapses the bar to just its red "Delete?"
              button — the sibling actions hide so the target is unambiguous. */}
          {!deleteArmed && onReply && (
            <Tooltip label={`Reply to ${noun}`}>
              <button
                type="button"
                onClick={onReply}
                className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
              >
                <MessageCircleReply size={12} />
              </button>
            </Tooltip>
          )}
          {!deleteArmed && (
            <Tooltip label={`Copy ${subject}`}>
              <button
                type="button"
                onClick={() => copy(entry.body)}
                className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
              </button>
            </Tooltip>
          )}
          {!deleteArmed && (
            <Tooltip label={`Edit ${subject}`}>
              <button
                type="button"
                onClick={startEdit}
                className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
              >
                <Pencil size={12} />
              </button>
            </Tooltip>
          )}
          {/* The inline delete confirm replaces the modal for this hover action
              (its generic "Delete this note?" couldn't say which line). The
              keyboard delete path keeps the modal (useKeyboardNavigation), and an
              empty-save delete stays unprompted as a Slack-style edit
              (SPEC#timeline). */}
          <InlineDeleteButton
            subject={subject}
            onConfirm={onRemove}
            onArmedChange={setDeleteArmed}
          />
        </span>
      )}
    </Wrapper>
  );
}
