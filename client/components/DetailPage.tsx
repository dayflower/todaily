import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { useState } from "react";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Item,
  type Size,
  type Status,
} from "../mock/types";
import { ageLabel } from "../mock/visuals";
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
}: Props) {
  const [tagDraft, setTagDraft] = useState("");
  const [commentDraft, setCommentDraft] = useState("");
  // Bumped after posting to remount the composer editor empty.
  const [composerKey, setComposerKey] = useState(0);

  const commitTag = () => {
    const t = tagDraft.trim();
    if (t) onAddTag(item.id, t);
    setTagDraft("");
  };

  const postComment = () => {
    const body = commentDraft.trim();
    if (!body) return;
    onAddComment(item.id, body);
    setCommentDraft("");
    setComposerKey((k) => k + 1);
  };

  return (
    <div className="mx-auto max-w-4xl px-6 py-6 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={16} /> Back to list
      </button>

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
          <StarButton
            on={item.starred}
            onToggle={() => onToggleStar(item.id)}
          />
        </div>
        <h1 className="flex-1 text-2xl font-semibold text-slate-800">
          {item.title}
        </h1>
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          Status
          <StatusPill
            status={item.status}
            onChange={(s) => onChangeStatus(item.id, s)}
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          Horizon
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
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          Size
          <SizePill
            size={item.size}
            onChange={(s) => onChangeSize(item.id, s)}
          />
        </div>
      </div>

      {/* tags */}
      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
          Tags
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {item.tags.map((t) => (
            <span
              key={t}
              className="flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-sm text-slate-600"
            >
              #{t}
              <button
                type="button"
                onClick={() => onRemoveTag(item.id, t)}
                className="cursor-pointer text-slate-400 hover:text-slate-600"
                aria-label={`remove ${t}`}
              >
                <X size={12} />
              </button>
            </span>
          ))}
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
        </div>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
          Details
        </h2>
        <MarkdownEditor
          key={`detail-${item.id}`}
          value={item.detail}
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
          onChange={(md) => onChangeWiki(item.id, md)}
          placeholder="Write wiki…"
          minHeight="8rem"
        />
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-2">
          Comments
        </h2>
        <ul className="space-y-3">
          {item.comments.map((c) => (
            <li key={c.id} className="rounded-lg bg-slate-50 p-3">
              <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                <span>{ageLabel(c.createdAt)}</span>
                <button
                  type="button"
                  onClick={() => onRemoveComment(item.id, c.id)}
                  className="cursor-pointer hover:text-slate-600"
                  aria-label="remove comment"
                >
                  <X size={12} />
                </button>
              </div>
              <MarkdownEditor
                key={`comment-${c.id}`}
                value={c.body}
                editable={false}
                minHeight="1rem"
              />
            </li>
          ))}
        </ul>

        <div className="mt-3 space-y-2">
          <MarkdownEditor
            key={`comment-new-${item.id}-${composerKey}`}
            value=""
            onChange={setCommentDraft}
            placeholder="Add a comment…"
            minHeight="3rem"
          />
          <button
            type="button"
            onClick={postComment}
            disabled={!commentDraft.trim()}
            className="cursor-pointer rounded-lg bg-slate-800 px-3 py-1 text-sm text-white disabled:cursor-default disabled:bg-slate-300"
          >
            Comment
          </button>
        </div>
      </section>

      <p className="text-xs text-slate-300">
        Updated {ageLabel(item.updatedAt)}
      </p>
    </div>
  );
}
