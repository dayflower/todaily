import {
  ArrowDownAZ,
  Clock,
  FileText,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { isMac } from "../lib/platform";
import { formatDate } from "../lib/visuals";
import type { WikiRef } from "../store/types";
import { CopyTextButton } from "./CopyTextButton";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { Tooltip } from "./Tooltip";

type SortMode = "recent" | "name";

interface Props {
  /** Every wiki page in the vault (names + mtime), unsorted. */
  pages: WikiRef[];
  loading: boolean;
  /** Open a page (`#/wiki/:name`). */
  onOpen: (name: string) => void;
  /** Create a fresh date+time-named page and open it (created on first edit). */
  onNew: () => void;
  /** Delete a page's file. */
  onDelete: (name: string) => void;
  /** DailyTasks-pane visibility + toggle (hosted at the header's right edge off-mac). */
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}

// A fixed (non-scrolling) label header naming the view (mirrors DailyNotesPage):
// the Wiki index is a main-column mode, not a back-navigable sub-page, so there
// is no Back affordance. On macOS the label lives in the unified titlebar (see
// TitleBar / App), so this in-pane header is dropped there.
function Header({
  dailyTasksVisible,
  onToggleDailyTasks,
}: {
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}) {
  if (isMac) return null;
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 px-6">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Wiki
      </span>
      <DailyTasksToggle
        visible={dailyTasksVisible}
        onToggle={onToggleDailyTasks}
        className="ml-auto"
      />
    </div>
  );
}

// The standalone Wiki index (SPEC#wiki): a full-page list of every wiki page in
// the vault, reached from the Rail's Wiki icon. A fixed title row hosts the New
// button, a recent/name sort toggle, and a filter box; the list below scrolls.
// Each row opens its page; a hover trash deletes it. Creating is Obsidian-style
// (lazy) — `onNew` just navigates to a fresh name, so the page appears here only
// after its first edit.
export function WikiListPage({
  pages,
  loading,
  onOpen,
  onNew,
  onDelete,
  dailyTasksVisible,
  onToggleDailyTasks,
}: Props) {
  const spellCheck = useSpellCheck();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? pages.filter((p) => p.name.toLowerCase().includes(q))
      : pages;
    const sorted = [...filtered];
    sorted.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : // Recent first: newest mtime on top (ISO strings sort chronologically).
          b.updatedAt.localeCompare(a.updatedAt),
    );
    return sorted;
  }, [pages, query, sort]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        dailyTasksVisible={dailyTasksVisible}
        onToggleDailyTasks={onToggleDailyTasks}
      />

      {/* Fixed title + controls — stay put while the list scrolls below. */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-3">
        <h1 className="text-2xl font-semibold text-slate-800">Wiki</h1>
        <span className="text-sm text-slate-400">{pages.length}</span>
        <button
          type="button"
          onClick={onNew}
          className="ml-auto flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1.5 text-sm text-white hover:bg-primary-700"
        >
          <Plus size={15} /> New page
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-2 px-6 pb-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 focus-within:border-primary-300">
          <Search size={15} className="shrink-0 text-slate-400" />
          <input
            // biome-ignore lint/a11y/noAutofocus: switching to the Wiki view should land the cursor in the filter
            autoFocus
            spellCheck={spellCheck}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter pages…"
            className="min-w-0 flex-1 text-sm focus:outline-none"
          />
        </div>
        {/* Recent / name sort toggle (both selectable, per design). */}
        <div className="flex shrink-0 items-center rounded-lg border border-slate-200 p-0.5">
          <SortButton
            active={sort === "recent"}
            onClick={() => setSort("recent")}
            label="Recent"
          >
            <Clock size={14} />
          </SortButton>
          <SortButton
            active={sort === "name"}
            onClick={() => setSort("name")}
            label="Name"
          >
            <ArrowDownAZ size={14} />
          </SortButton>
        </div>
      </div>

      {/* The only scrolling pane. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {loading ? (
          <div className="px-2 text-sm text-slate-400">Loading…</div>
        ) : pages.length === 0 ? (
          <div className="grid h-full place-items-center text-center text-slate-400">
            <p className="text-sm">
              No wiki pages yet.
              <br />
              Create one with <span className="font-medium">New page</span>, or
              type a <code>[[wikilink]]</code> in any note.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No pages match “{query.trim()}”.</p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visible.map((p) => (
              <WikiRow
                key={p.name}
                page={p}
                onOpen={onOpen}
                onDelete={onDelete}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SortButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={`Sort by ${label.toLowerCase()}`}
      className={[
        "flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs",
        active
          ? "bg-primary-100 text-primary-700"
          : "text-slate-500 hover:bg-slate-100",
      ].join(" ")}
    >
      {children}
      {label}
    </button>
  );
}

interface WikiRowProps {
  page: WikiRef;
  onOpen: (name: string) => void;
  onDelete: (name: string) => void;
}

// One page row: a leading page icon, the name (click → page), the last-modified
// time, and a hover-revealed delete (mirrors the DailyTaskPane row affordances).
function WikiRow({ page, onOpen, onDelete }: WikiRowProps) {
  const confirm = useConfirm();
  return (
    <li className="group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100">
      <FileText size={15} className="shrink-0 text-slate-400" />
      <button
        type="button"
        onClick={() => onOpen(page.name)}
        title={page.name}
        className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm text-slate-700 hover:text-slate-900 hover:underline"
      >
        {page.name}
      </button>
      <time
        className="shrink-0 text-xs text-slate-400 tabular-nums"
        title={`Last modified ${formatDate(page.updatedAt)}`}
      >
        {formatDate(page.updatedAt)}
      </time>
      <CopyTextButton
        getText={() => page.name}
        label="Copy title"
        size={13}
        className="grid size-6 place-items-center p-0 opacity-0 transition-opacity group-hover:opacity-100"
      />
      <Tooltip label="Delete page">
        <button
          type="button"
          onClick={async () => {
            if (
              await confirm({
                title: `Delete wiki page "${page.name}"?`,
                tone: "danger",
              })
            )
              onDelete(page.name);
          }}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-slate-400 opacity-0 transition-opacity hover:bg-slate-200 hover:text-red-600 group-hover:opacity-100"
        >
          <Trash2 size={13} />
        </button>
      </Tooltip>
    </li>
  );
}
