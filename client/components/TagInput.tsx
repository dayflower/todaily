import { X } from "lucide-react";
import { useState } from "react";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { navigate } from "../hooks/useRoute";
import { Tooltip } from "./Tooltip";

// The shared tag editor used by every detail surface (item / dailyTask / wiki):
// a wrap of `#tag` badges (each with a hover-revealed remove button) followed by
// an inline add field. Enter or blur commits; a leading `#` is stripped so
// "#foo"/"##foo" both store as "foo". The owning page binds the entity id into
// `onAdd`/`onRemove` (wiki has none), so this component stays id-agnostic.
// Clicking a badge opens that tag's search page (`#/tag/:name`), even when
// read-only — the same default navigation MarkdownEditor gives inline `#foo`.

interface TagInputProps {
  tags: string[];
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
  /** Read-only surface (archived item detail) — hides add/remove, shows "No tags". */
  readOnly?: boolean;
  /** Badge + input scale: "sm" (item detail) or "xs" (dailyTask / wiki, default). */
  size?: "xs" | "sm";
  /** The flex wrapper classes (padding/gap differ per page). */
  className?: string;
}

export function TagInput({
  tags,
  onAdd,
  onRemove,
  readOnly = false,
  size = "xs",
  className,
}: TagInputProps) {
  const spellCheck = useSpellCheck();
  const [draft, setDraft] = useState("");
  const textClass = size === "sm" ? "text-sm" : "text-xs";
  const inputWidthClass = size === "sm" ? "w-28" : "w-24";

  const commit = () => {
    // Strip leading "#" so "#foo"/"##foo" are stored as "foo".
    const t = draft.trim().replace(/^#+/, "").trim();
    if (t) onAdd(t);
    setDraft("");
  };

  return (
    <div className={className}>
      {readOnly && tags.length === 0 && (
        <span className={`${textClass} text-slate-400`}>No tags</span>
      )}
      {tags.map((t) => (
        <span
          key={t}
          className={`flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 ${textClass} text-slate-600`}
        >
          <button
            type="button"
            onClick={() => navigate(`#/tag/${encodeURIComponent(t)}`)}
            className="cursor-pointer hover:text-primary-600 hover:underline"
          >
            #{t}
          </button>
          {!readOnly && (
            <Tooltip label={`Remove tag ${t}`}>
              <button
                type="button"
                onClick={() => onRemove(t)}
                className="cursor-pointer text-slate-400 hover:text-slate-600"
              >
                <X size={12} />
              </button>
            </Tooltip>
          )}
        </span>
      ))}
      {!readOnly && (
        <input
          spellCheck={spellCheck}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commit();
          }}
          onBlur={commit}
          placeholder="Add tag…"
          className={`${inputWidthClass} rounded border border-slate-200 px-2 py-0.5 ${textClass} focus:border-primary-300 focus:outline-none`}
        />
      )}
    </div>
  );
}
