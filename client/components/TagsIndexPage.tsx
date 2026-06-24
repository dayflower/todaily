import { ArrowDownAZ, Hash, Search, TrendingUp } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { isMac } from "../lib/platform";
import type { TagCount } from "../store/types";
import { DailyTasksToggle } from "./DailyTasksToggle";

type SortMode = "count" | "name";

interface Props {
  /** Every distinct tag in the working set with its count, unsorted. */
  tags: TagCount[];
  loading: boolean;
  /** Open a tag's search page (`#/tag/:name`). */
  onOpen: (tag: string) => void;
  /** DailyTasks-pane visibility + toggle (hosted at the header's right edge off-mac). */
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}

// A fixed (non-scrolling) label header naming the view (mirrors WikiListPage):
// the Tags index is a main-column mode, not a back-navigable sub-page, so there
// is no Back affordance. On macOS the label lives in the unified titlebar.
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
        Tags
      </span>
      <DailyTasksToggle
        visible={dailyTasksVisible}
        onToggle={onToggleDailyTasks}
        className="ml-auto"
      />
    </div>
  );
}

// The cross-cutting Tags index (SPEC#tags): a full-page list of every tag across
// the working set (active tasks, wiki pages, the day's daily tasks + log notes),
// reached from the Rail's Tags icon — a peer of the Todo / Notes / Wiki views. A
// fixed title row hosts a count/name sort toggle and a filter box; the list
// below scrolls. Each row opens that tag's `#/tag/:name` search page.
export function TagsIndexPage({
  tags,
  loading,
  onOpen,
  dailyTasksVisible,
  onToggleDailyTasks,
}: Props) {
  const spellCheck = useSpellCheck();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("count");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? tags.filter((t) => t.tag.toLowerCase().includes(q))
      : tags;
    const sorted = [...filtered];
    sorted.sort((a, b) =>
      sort === "name"
        ? a.tag.localeCompare(b.tag)
        : // Count first: most-used on top; ties fall back to name order.
          b.count - a.count || a.tag.localeCompare(b.tag),
    );
    return sorted;
  }, [tags, query, sort]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        dailyTasksVisible={dailyTasksVisible}
        onToggleDailyTasks={onToggleDailyTasks}
      />

      {/* Fixed title + controls — stay put while the list scrolls below. */}
      <div className="flex shrink-0 items-center gap-3 px-6 pt-6 pb-3">
        <h1 className="text-2xl font-semibold text-slate-800">Tags</h1>
        <span className="text-sm text-slate-400">{tags.length}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2 px-6 pb-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 focus-within:border-primary-300">
          <Search size={15} className="shrink-0 text-slate-400" />
          <input
            // biome-ignore lint/a11y/noAutofocus: switching to the Tags view should land the cursor in the filter
            autoFocus
            spellCheck={spellCheck}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter tags…"
            className="min-w-0 flex-1 text-sm focus:outline-none"
          />
        </div>
        {/* Count / name sort toggle (both selectable, mirrors WikiListPage). */}
        <div className="flex shrink-0 items-center rounded-lg border border-slate-200 p-0.5">
          <SortButton
            active={sort === "count"}
            onClick={() => setSort("count")}
            label="Count"
          >
            <TrendingUp size={14} />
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
        ) : tags.length === 0 ? (
          <div className="grid h-full place-items-center text-center text-slate-400">
            <p className="text-sm">
              No tags yet.
              <br />
              Add <code>#tags</code> to tasks, wiki pages, dailyTasks, or notes.
            </p>
          </div>
        ) : visible.length === 0 ? (
          <div className="grid h-full place-items-center text-slate-400">
            <p className="text-sm">No tags match “{query.trim()}”.</p>
          </div>
        ) : (
          <ul className="space-y-0.5">
            {visible.map((t) => (
              <TagRow key={t.tag} entry={t} onOpen={onOpen} />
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

// One tag row: a leading hash icon, the tag name (click → its search page), and
// the count (mirrors the WikiListPage row affordances).
function TagRow({
  entry,
  onOpen,
}: {
  entry: TagCount;
  onOpen: (tag: string) => void;
}) {
  return (
    <li className="group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100">
      <Hash size={15} className="shrink-0 text-cyan-600" />
      <button
        type="button"
        onClick={() => onOpen(entry.tag)}
        title={entry.tag}
        className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm text-slate-700 hover:text-slate-900 hover:underline"
      >
        {entry.tag}
      </button>
      <span className="shrink-0 text-xs text-slate-400 tabular-nums">
        {entry.count}
      </span>
    </li>
  );
}
