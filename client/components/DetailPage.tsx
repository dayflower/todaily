import {
  Archive,
  ArrowLeft,
  ChevronRight,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Comment } from "../domain/types";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Item,
  type Size,
  STATUS_LABEL,
  type Status,
} from "../domain/types";
import {
  ageLabel,
  formatDate,
  formatTime,
  SIZE_LABEL,
  STATUS_STYLE,
} from "../lib/visuals";
import { Composer } from "./Composer";
import { ItemRow } from "./ItemRow";
import { MarkdownEditor } from "./MarkdownEditor";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";

interface Props {
  item: Item;
  parent: Item | null;
  subItems: Item[];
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
  onChangeDetail: (id: string, md: string) => void;
  onChangeWiki: (id: string, md: string) => void;
  onAddComment: (id: string, body: string) => void;
  onRemoveComment: (id: string, commentId: string) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
  /** Archived items render read-only — view notes without un-archiving. */
  readOnly?: boolean;
}

// Full-page detail view. Details / Wiki / Comments are real Lexical editors
// (Markdown round-trip) via MarkdownEditor.
export function DetailPage({
  item,
  parent,
  subItems,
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
  onChangeDetail,
  onChangeWiki,
  onAddComment,
  onRemoveComment,
  onArchive,
  onRestore,
  readOnly = false,
}: Props) {
  const [tagDraft, setTagDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll the comment pane to its newest entry (like the activity log)
  // whenever the comment list changes or we switch to another item.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on each change
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [item.id, item.comments.length]);

  const commitTag = () => {
    const t = tagDraft.trim();
    if (t) onAddTag(item.id, t);
    setTagDraft("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Top pane: meta, details, sub-todos, and wiki — scrolls independently
          of the comment pane below. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
          >
            <ArrowLeft size={16} /> Back to list
          </button>
          {readOnly ? (
            <button
              type="button"
              onClick={() => onRestore(item.id)}
              className="flex cursor-pointer items-center gap-1 rounded-lg bg-slate-800 px-3 py-1 text-sm text-white hover:bg-slate-700"
            >
              <RotateCcw size={14} /> Restore
            </button>
          ) : (
            item.status === "done" && (
              <button
                type="button"
                onClick={() => onArchive(item.id)}
                className="flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 px-3 py-1 text-sm text-slate-500 hover:bg-slate-100"
              >
                <Archive size={14} /> Archive
              </button>
            )
          )}
        </div>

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
          </nav>
        )}

        <div className="flex items-start gap-3">
          <div className="pt-1.5">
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
          </div>
          <h1 className="flex-1 text-2xl font-semibold text-slate-800">
            {item.title}
          </h1>
        </div>

        <div className="text-right text-xs text-slate-400">
          Created {formatDate(item.createdAt)} · Updated{" "}
          {formatDate(item.updatedAt)}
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

        {/* tags */}
        <section>
          <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
            Tags
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {item.tags.length === 0 && readOnly && (
              <span className="text-sm text-slate-400">None</span>
            )}
            {item.tags.map((t) => (
              <span
                key={t}
                className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-sm text-slate-600"
              >
                #{t}
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => onRemoveTag(item.id, t)}
                    className="cursor-pointer text-slate-400 hover:text-slate-600"
                    aria-label={`remove ${t}`}
                  >
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
            {!readOnly && (
              <input
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitTag();
                }}
                onBlur={commitTag}
                placeholder="Add tag…"
                className="w-28 rounded border border-slate-200 px-2 py-0.5 text-sm focus:border-blue-300 focus:outline-none"
              />
            )}
          </div>
        </section>

        <section>
          <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
            Details
          </h2>
          <MarkdownEditor
            key={`detail-${item.id}`}
            value={item.detail}
            editable={!readOnly}
            onChange={(md) => onChangeDetail(item.id, md)}
            placeholder="Write details…"
          />
        </section>

        <section>
          <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
            Sub-todos
          </h2>
          {subItems.length === 0 ? (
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
                  onOpen={onOpen}
                  onRename={onRename}
                  onToggleDone={onToggleDone}
                  onChangeStatus={onChangeStatus}
                  onChangeHorizon={onChangeHorizon}
                  onChangeSize={onChangeSize}
                  onToggleStar={onToggleStar}
                  onDelete={onDelete}
                  onArchive={onArchive}
                />
              ))}
            </div>
          )}
        </section>

        <section>
          <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
            Wiki
          </h2>
          <MarkdownEditor
            key={`wiki-${item.id}`}
            value={item.wiki}
            editable={!readOnly}
            onChange={(md) => onChangeWiki(item.id, md)}
            placeholder="Write wiki…"
            minHeight="8rem"
          />
        </section>
      </div>

      {/* Bottom comment pane: a fixed-height (~30vh) activity-log-style region
          that scrolls independently of the detail above it, with the composer
          pinned at its bottom. Comments are bottom-aligned (newest near the
          composer) and auto-scrolled, mirroring the activity log. */}
      <section className="flex h-[30vh] shrink-0 flex-col border-t border-slate-200 bg-slate-50">
        <header className="shrink-0 px-4 pt-2 text-xs font-semibold uppercase text-slate-400">
          Comments
        </header>
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
        >
          {item.comments.length === 0 ? (
            <div className="grid h-full place-items-center text-slate-400">
              <p className="text-sm">No comments yet.</p>
            </div>
          ) : (
            // Slack-style timeline (like the activity log): a fixed time gutter,
            // the comment body as borderless read-only Markdown, and a
            // hover-revealed delete. Repeated minutes collapse their timestamp.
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
                  onRemove={() => onRemoveComment(item.id, c.id)}
                />
              ))}
            </ul>
          )}
        </div>
        {/* Pinned composer. Reuses the activity-log Composer so comment entry
            matches the timeline: Enter sends, Shift+Enter inserts a newline.
            Keyed per item so switching items resets the draft. */}
        {!readOnly && (
          <Composer
            key={`comment-composer-${item.id}`}
            onSend={(md) => onAddComment(item.id, md)}
            placeholder="Add a comment…  (Enter to send)"
          />
        )}
      </section>
    </div>
  );
}

interface CommentLineProps {
  comment: Comment;
  /** Hide the timestamp when this comment shares its minute with the one above. */
  showTime: boolean;
  readOnly: boolean;
  onRemove: () => void;
}

// One comment rendered as a dense activity-log line: a fixed time gutter (full
// date on hover), borderless read-only Markdown, and a hover-revealed delete.
function CommentLine({
  comment,
  showTime,
  readOnly,
  onRemove,
}: CommentLineProps) {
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
      {!readOnly && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Delete comment"
          className="shrink-0 cursor-pointer self-start rounded p-0.5 text-slate-400 opacity-0 transition-opacity hover:bg-slate-200 hover:text-red-600 group-hover:opacity-100"
        >
          <Trash2 size={12} />
        </button>
      )}
    </li>
  );
}
