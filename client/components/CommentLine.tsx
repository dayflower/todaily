import {
  Check,
  Copy,
  MessageCircleReply,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CommentEntry } from "../domain/types";
import { formatDate, formatTime } from "../lib/visuals";
import { MarkdownEditor } from "./MarkdownEditor";
import { Tooltip } from "./Tooltip";

// The shared comment thread surface used by every Comments pane (item detail /
// meeting / wiki). One top-level comment rendered as a dense activity-log line —
// a fixed time gutter (full date on hover), borderless read-only Markdown, and
// hover-revealed reply / copy / edit / delete — over a one-level reply thread.
// Mirrors the Timeline pane's LogBubble / ReplyLine / ReplyComposer, but keyed on
// `data-comment-cursor-id` so App's comment keyboard region drives it.

interface CommentLineProps {
  comment: CommentEntry;
  /** Hide the timestamp when this comment shares its minute with the one above. */
  showTime: boolean;
  /** Read-only surface (archived item detail) — hides every editing action. */
  readOnly?: boolean;
  /** The keyboard cursor id (a comment OR a reply); rings whichever it targets. */
  cursorId?: string | null;
  /** The `e`-key edit target (a comment OR a reply); opens that line's editor. */
  editingId?: string | null;
  /** Clear the keyboard edit target once an editor closes (commit / cancel). */
  onEditingDone?: () => void;
  onEdit: (body: string) => void;
  onRemove: () => void;
  onAddReply: (body: string) => void;
  onEditReply: (replyId: string, body: string) => void;
  onRemoveReply: (replyId: string) => void;
}

export function CommentLine({
  comment,
  showTime,
  readOnly = false,
  cursorId = null,
  editingId = null,
  onEditingDone,
  onEdit,
  onRemove,
  onAddReply,
  onEditReply,
  onRemoveReply,
}: CommentLineProps) {
  const isCursor = comment.id === cursorId;
  const forceEditing = editingId === comment.id;
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [replying, setReplying] = useState(false);
  // Latest edited Markdown (kept in a ref so Save reads it without a stale
  // closure). Seeded from the comment body each time editing starts.
  const draftRef = useRef(comment.body);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const replies = comment.replies ?? [];

  const startEdit = () => {
    draftRef.current = comment.body;
    setEditing(true);
  };
  // Clearing edit mode also tells the parent to drop its keyboard-edit target,
  // so a later `e` on the same comment re-triggers (mirrors LogBubble).
  const finishEdit = () => {
    setEditing(false);
    onEditingDone?.();
  };

  // Enter edit mode when `forceEditing` flips false→true on a mounted line — the
  // `e` keyboard edit path. The ref guards re-runs from unrelated prop changes
  // (e.g. a reconciled body).
  const wasForceEditing = useRef(forceEditing);
  useEffect(() => {
    if (forceEditing && !wasForceEditing.current) {
      draftRef.current = comment.body;
      setEditing(true);
    }
    wasForceEditing.current = forceEditing;
  }, [forceEditing, comment.body]);

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(comment.body);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied/unavailable — leave icon unchanged.
    }
  };

  const save = () => {
    const body = draftRef.current.trim();
    // Empty edit deletes the comment (Slack-style); otherwise persist the change.
    if (body === "") onRemove();
    else if (body !== comment.body) onEdit(body);
    finishEdit();
  };

  // The comment row — the editor when editing, else the read-only line with its
  // hover actions. Wrapped (with the thread below) in one `<li>` per comment.
  const commentRow = editing ? (
    <div className="flex items-start gap-2 px-2 py-1">
      <TimeGutter at={comment.createdAt} show={showTime} className="pt-1.5" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <MarkdownEditor
          key={`comment-edit-${comment.id}`}
          value={comment.body}
          onChange={(md) => {
            draftRef.current = md;
          }}
          onChangeDebounceMs={0}
          autoFocus
          placeholder="Edit comment…"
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
          ? "ring-1 ring-primary-300 bg-primary-50/40"
          : "hover:bg-slate-100"
      }`}
    >
      <TimeGutter at={comment.createdAt} show={showTime} />
      <div className="min-w-0 flex-1">
        <MarkdownEditor
          key={`comment-view-${comment.id}-${comment.editedAt ?? ""}`}
          value={comment.body}
          editable={false}
          bordered={false}
          minHeight="0"
          textClassName="text-base text-slate-700"
        />
      </div>
      {comment.editedAt && (
        <span className="shrink-0 text-xs text-slate-300 italic">edited</span>
      )}
      {!readOnly && (
        <span
          className={`mt-1 shrink-0 flex gap-0.5 self-start transition-opacity ${
            isCursor ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <Tooltip label="Reply to comment">
            <button
              type="button"
              onClick={() => setReplying(true)}
              className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            >
              <MessageCircleReply size={12} />
            </button>
          </Tooltip>
          <Tooltip label="Copy comment">
            <button
              type="button"
              onClick={copyBody}
              className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
            </button>
          </Tooltip>
          <Tooltip label="Edit comment">
            <button
              type="button"
              onClick={startEdit}
              className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            >
              <Pencil size={12} />
            </button>
          </Tooltip>
          <Tooltip label="Delete comment">
            <button
              type="button"
              onClick={onRemove}
              className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-600"
            >
              <Trash2 size={12} />
            </button>
          </Tooltip>
        </span>
      )}
    </div>
  );

  return (
    <li data-comment-cursor-id={comment.id}>
      {commentRow}
      {(replies.length > 0 || replying) && (
        // The thread: replies indented under the comment (past the time gutter)
        // with a thin rail, plus the reply editor when open.
        <div className="ml-12 border-l-2 border-slate-200 pl-1.5">
          {replies.length > 0 && (
            <ul className="space-y-0.5">
              {replies.map((reply, i) => (
                <ReplyLine
                  key={reply.id}
                  reply={reply}
                  showTime={
                    i === 0 ||
                    formatTime(reply.createdAt) !==
                      formatTime(replies[i - 1].createdAt)
                  }
                  readOnly={readOnly}
                  isCursor={reply.id === cursorId}
                  forceEditing={editingId === reply.id}
                  onEditingDone={onEditingDone}
                  onEdit={(body) => onEditReply(reply.id, body)}
                  onRemove={() => onRemoveReply(reply.id)}
                />
              ))}
            </ul>
          )}
          {replying && !readOnly && (
            <ReplyComposer
              onSend={(body) => onAddReply(body)}
              onExit={() => setReplying(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

// Fixed-width time gutter (full date on hover) shared by the comment and reply
// lines. Renders blank (but keeps its width) when `show` is false, so consecutive
// same-minute lines align without repeating the timestamp.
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
      title={formatDate(at)}
    >
      {show ? formatTime(at) : ""}
    </time>
  );
}

interface ReplyLineProps {
  reply: CommentEntry;
  /** Hide the timestamp when this reply shares its minute with the one above. */
  showTime: boolean;
  readOnly: boolean;
  isCursor: boolean;
  forceEditing: boolean;
  onEditingDone?: () => void;
  onEdit: (body: string) => void;
  onRemove: () => void;
}

// One reply under a comment: the same dense, borderless line (smaller text), with
// hover-revealed copy/edit/delete. Editing swaps in an inline editor; an empty
// save deletes the reply (mirrors the comment row and the timeline's ReplyLine).
function ReplyLine({
  reply,
  showTime,
  readOnly,
  isCursor,
  forceEditing,
  onEditingDone,
  onEdit,
  onRemove,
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
  const finishEdit = () => {
    setEditing(false);
    onEditingDone?.();
  };

  const wasForceEditing = useRef(forceEditing);
  useEffect(() => {
    if (forceEditing && !wasForceEditing.current) {
      draftRef.current = reply.body;
      setEditing(true);
    }
    wasForceEditing.current = forceEditing;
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
        data-comment-cursor-id={reply.id}
        className="flex items-start gap-2 px-2 py-1"
      >
        <TimeGutter at={reply.createdAt} show={showTime} className="pt-1.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <MarkdownEditor
            key={`comment-reply-edit-${reply.id}`}
            value={reply.body}
            onChange={(md) => {
              draftRef.current = md;
            }}
            onChangeDebounceMs={0}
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
      data-comment-cursor-id={reply.id}
      className={`group/reply flex items-baseline gap-2 rounded px-2 py-0.5 ${
        isCursor
          ? "ring-1 ring-primary-300 bg-primary-50/40"
          : "hover:bg-slate-100"
      }`}
    >
      <TimeGutter at={reply.createdAt} show={showTime} />
      <div className="min-w-0 flex-1">
        <MarkdownEditor
          key={`comment-reply-view-${reply.id}-${reply.editedAt ?? ""}`}
          value={reply.body}
          editable={false}
          bordered={false}
          minHeight="0"
          textClassName="text-base text-slate-700"
        />
      </div>
      {reply.editedAt && (
        <span className="shrink-0 text-xs text-slate-300 italic">edited</span>
      )}
      {!readOnly && (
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
      )}
    </li>
  );
}

// The inline editor for a new reply, pinned under the thread — chat-style, no
// buttons: Shift+Enter sends and keeps the thread open (the editor remounts empty
// for the next reply), while plain Enter inserts a newline so a reply can hold
// multi-line prose / Markdown lists. Escape exits; losing focus also exits.
// Mirrors the Timeline pane's ReplyComposer.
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
