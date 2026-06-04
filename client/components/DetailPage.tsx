import { ArrowLeft, X } from "lucide-react";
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
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";

interface Props {
  item: Item;
  subItems: Item[];
  onBack: () => void;
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onAddTag: (id: string, tag: string) => void;
  onRemoveTag: (id: string, tag: string) => void;
}

// Full-page detail view. The detail / wiki / comments areas are static
// placeholders where Lexical will live later.
export function DetailPage({
  item,
  subItems,
  onBack,
  onOpen,
  onChangeStatus,
  onChangeHorizon,
  onChangeSize,
  onToggleStar,
  onAddTag,
  onRemoveTag,
}: Props) {
  const [tagDraft, setTagDraft] = useState("");

  const commitTag = () => {
    const t = tagDraft.trim();
    if (t) onAddTag(item.id, t);
    setTagDraft("");
  };

  return (
    <div className="mx-auto max-w-2xl px-6 py-6 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={16} /> Back to list
      </button>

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
                  "rounded-md px-2 py-0.5",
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
                className="text-slate-400 hover:text-slate-600"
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
        <pre className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm text-slate-700 font-sans">
          {item.detail || "(empty)"}
        </pre>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
          Sub-todos
        </h2>
        {subItems.length === 0 ? (
          <p className="text-sm text-slate-400">None</p>
        ) : (
          <ul className="space-y-1">
            {subItems.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm text-slate-700 hover:bg-slate-50"
                >
                  <StatusPill
                    status={c.status}
                    onChange={(s) => onChangeStatus(c.id, s)}
                  />
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
          Wiki
        </h2>
        <div className="rounded border border-dashed border-slate-200 p-3 text-sm text-slate-400">
          Lexical editor goes here
        </div>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase text-slate-400 mb-1">
          Comments
        </h2>
        <div className="rounded border border-dashed border-slate-200 p-3 text-sm text-slate-400">
          Comments (Lexical)
        </div>
      </section>

      <p className="text-xs text-slate-300">
        Updated {ageLabel(item.updatedAt)}
      </p>
    </div>
  );
}
