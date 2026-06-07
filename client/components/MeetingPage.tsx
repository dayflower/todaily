import { ArrowLeft, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Comment, Meeting } from "../domain/types";
import { formatDate, formatTime } from "../lib/visuals";
import { Composer } from "./Composer";
import { MarkdownEditor } from "./MarkdownEditor";

interface Props {
  /** The meeting being viewed, or null while loading / once it no longer exists
   *  (meetings are day-scoped — at end-of-day they leave the list for the vault). */
  meeting: Meeting | null;
  onBack: () => void;
  /** Persist the edited minutes body (App debounces the write through the store). */
  onChangeWiki: (id: string, md: string) => void;
  onAddComment: (id: string, body: string) => void;
  onRemoveComment: (id: string, commentId: string) => void;
}

// Full-page meeting minutes view: a long-form Markdown editor (the `wiki` body)
// over a Slack-style comment pane, mirroring the item DetailPage's note surface.
// Opened from a Meetings-list link (`#/meeting/:id`).
export function MeetingPage({
  meeting,
  onBack,
  onChangeWiki,
  onAddComment,
  onRemoveComment,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll the comment pane to its newest entry whenever the list changes
  // or we switch meetings (mirrors the activity log / DetailPage).
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on each change
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [meeting?.id, meeting?.comments.length]);

  if (!meeting) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
          >
            <ArrowLeft size={16} /> Back
          </button>
          <p className="text-sm text-slate-400">
            This meeting is no longer in today's list. Its minutes were exported
            to the vault at end of day.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top pane: title + minutes — scrolls independently of the comment pane. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 space-y-6">
        <button
          type="button"
          onClick={onBack}
          className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
        >
          <ArrowLeft size={16} /> Back
        </button>

        <h1 className="text-2xl font-semibold text-slate-800">
          {meeting.title}
        </h1>

        <section>
          <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
            Minutes
          </h2>
          <MarkdownEditor
            // Remount when switching meetings so the editor re-controls cleanly.
            key={`minutes-${meeting.id}`}
            value={meeting.wiki}
            onChange={(md) => onChangeWiki(meeting.id, md)}
            placeholder="Write the minutes…"
            minHeight="12rem"
            // A longer debounce: each onChange persists the whole field.
            onChangeDebounceMs={600}
          />
        </section>
      </div>

      {/* Bottom comment pane: a fixed-height activity-log-style region with the
          composer pinned at its bottom (mirrors the item DetailPage). */}
      <section className="flex h-[30vh] shrink-0 flex-col border-t border-slate-200 bg-slate-50">
        <header className="shrink-0 px-4 pt-2 text-xs font-semibold uppercase text-slate-400">
          Comments
        </header>
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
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
                  onRemove={() => onRemoveComment(meeting.id, c.id)}
                />
              ))}
            </ul>
          )}
        </div>
        <Composer
          key={`meeting-comment-composer-${meeting.id}`}
          onSend={(md) => onAddComment(meeting.id, md)}
          placeholder="Add a comment…  (Enter to send)"
        />
      </section>
    </div>
  );
}

interface CommentLineProps {
  comment: Comment;
  /** Hide the timestamp when this comment shares its minute with the one above. */
  showTime: boolean;
  onRemove: () => void;
}

// One comment as a dense activity-log line: a fixed time gutter (full date on
// hover), borderless read-only Markdown, and a hover-revealed delete.
function CommentLine({ comment, showTime, onRemove }: CommentLineProps) {
  return (
    <li className="group flex items-baseline gap-2 rounded px-2 py-0.5 hover:bg-slate-100">
      <time
        className="w-10 shrink-0 text-right text-xs text-slate-400 tabular-nums"
        title={formatDate(comment.createdAt)}
      >
        {showTime ? formatTime(comment.createdAt) : ""}
      </time>
      <div className="min-w-0 flex-1">
        <MarkdownEditor
          key={`comment-${comment.id}`}
          value={comment.body}
          editable={false}
          bordered={false}
          minHeight="0"
          textClassName="text-base text-slate-700"
        />
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label="Delete comment"
        className="shrink-0 cursor-pointer self-start rounded p-0.5 text-slate-400 opacity-0 transition-opacity hover:bg-slate-200 hover:text-red-600 group-hover:opacity-100"
      >
        <Trash2 size={12} />
      </button>
    </li>
  );
}
