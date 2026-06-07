import { ArrowLeft } from "lucide-react";
import type { WikiPage as WikiPageModel } from "../domain/types";
import { MarkdownEditor } from "./MarkdownEditor";

interface Props {
  /** The page name from the `#/wiki/:name` route (the wikilink target). */
  name: string;
  /** The loaded page, or null while loading / before it exists (SPEC §6.7). */
  page: WikiPageModel | null;
  loading: boolean;
  onBack: () => void;
  /** Persist the edited body; App debounces the write through the store. */
  onChangeBody: (body: string) => void;
}

// Full-page standalone Wiki view (SPEC §6.7). A single Lexical Markdown editor
// over the page body, opened from any `[[Name]]` wikilink. A page that doesn't
// exist yet opens empty and is created on first save (Obsidian-style), so the
// only states are loading, new (empty), and existing.
export function WikiPage({ name, page, loading, onBack, onChangeBody }: Props) {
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

        <div className="flex items-baseline justify-between gap-3">
          <h1 className="flex-1 text-2xl font-semibold text-slate-800">
            {name}
          </h1>
          {!loading && page === null && (
            <span className="shrink-0 text-xs text-slate-400">
              New page — type to create it
            </span>
          )}
        </div>

        {loading ? (
          <div className="text-sm text-slate-400">Loading…</div>
        ) : (
          <MarkdownEditor
            // Remount when navigating between pages so the editor re-controls
            // from the new body cleanly.
            key={`wiki-${name}`}
            value={page?.body ?? ""}
            onChange={onChangeBody}
            placeholder="Write…"
            minHeight="16rem"
            // A longer debounce than the default: each onChange persists the
            // whole file, so coalesce keystrokes into fewer writes.
            onChangeDebounceMs={600}
          />
        )}
      </div>
    </div>
  );
}
