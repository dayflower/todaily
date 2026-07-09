import {
  ArrowDownAZ,
  Clock,
  FileText,
  Plus,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { useFlipAnimation } from "../hooks/useFlipAnimation";
import { isMac } from "../lib/platform";
import { formatDate } from "../lib/visuals";
import type { WikiRef } from "../store/types";
import { CopyTextButton } from "./CopyTextButton";
import { DailyTasksToggle } from "./DailyTasksToggle";
import { SlidingPillSelector } from "./SlidingPillSelector";
import { StarButton } from "./StarButton";
import { Tooltip } from "./Tooltip";

type SortMode = "recent" | "name";

// The two sort segments, in display (and pill-index) order.
const SORT_MODES: { mode: SortMode; label: string; icon: ReactNode }[] = [
  { mode: "recent", label: "Recent", icon: <Clock size={14} /> },
  { mode: "name", label: "Name", icon: <ArrowDownAZ size={14} /> },
];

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
  /** Toggle a page's star (App loads the page, flips `starred`, re-saves). */
  onToggleStar: (name: string, current: boolean) => void;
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
  onToggleStar,
  dailyTasksVisible,
  onToggleDailyTasks,
}: Props) {
  const spellCheck = useSpellCheck();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  // "Star on top" is an orthogonal modifier, not a sort mode: when on, starred
  // pages float to the top and the chosen sort (recent / name) still orders each
  // band (SPEC#wiki).
  const [starOnTop, setStarOnTop] = useState(false);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? pages.filter((p) => p.name.toLowerCase().includes(q))
      : pages;
    const byMode = (a: WikiRef, b: WikiRef) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : // Recent: newest mtime on top (ISO strings sort chronologically).
          b.updatedAt.localeCompare(a.updatedAt);
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      // Starred band first (when the modifier is on), then the chosen sort within
      // each band.
      if (starOnTop && a.starred !== b.starred) return a.starred ? -1 : 1;
      return byMode(a, b);
    });
    return sorted;
  }, [pages, query, sort, starOnTop]);

  // Slide rows to their new positions when the order changes (sort / star-on-top
  // / filter), instead of snapping. Keyed by the visible order.
  const flipRef = useFlipAnimation(visible.map((p) => p.name).join("\n"));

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
        {/* Recent / name sort selector — a sliding white pill (SlidingPillSelector,
            shared with the board + detail HorizonPicker). */}
        <SlidingPillSelector
          className="shrink-0"
          options={SORT_MODES.map(({ mode, label, icon }) => ({
            value: mode,
            label: (
              <>
                {icon}
                {label}
              </>
            ),
            title: `Sort by ${label.toLowerCase()}`,
          }))}
          value={sort}
          onChange={setSort}
        />
        {/* Star-on-top modifier — orthogonal to the sort mode (so it sits apart,
            right of the group): pins starred pages to the top, the chosen sort
            still orders within each band. */}
        <SortButton
          active={starOnTop}
          onClick={() => setStarOnTop((v) => !v)}
          label="Starred"
          title={
            starOnTop
              ? "Starred pinned to top — click to unpin"
              : "Pin starred pages to the top"
          }
          className="shrink-0 rounded-lg border border-slate-200 p-0.5"
        >
          <Star
            size={14}
            fill={starOnTop ? "currentColor" : "none"}
            className={starOnTop ? "text-amber-500" : undefined}
          />
        </SortButton>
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
                elemRef={flipRef(p.name)}
                page={p}
                onOpen={onOpen}
                onDelete={onDelete}
                onToggleStar={onToggleStar}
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
  title,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  // Defaults to "Sort by <label>"; overridden by the star-on-top toggle, which is
  // a modifier rather than a sort mode.
  title?: string;
  // Extra classes for a standalone button (e.g. its own border) vs. one sitting
  // inside a shared toggle group.
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title ?? `Sort by ${label.toLowerCase()}`}
      className={[
        // `transition-colors` so the selection highlight fades in/out, matching
        // the board's horizon selector.
        "flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors duration-150",
        active
          ? "bg-primary-100 text-primary-700"
          : "text-slate-500 hover:bg-slate-100",
        className ?? "",
      ].join(" ")}
    >
      {children}
      {label}
    </button>
  );
}

interface WikiRowProps {
  page: WikiRef;
  /** FLIP registrar for the row's `<li>` (slides it on reorder). */
  elemRef: (el: HTMLElement | null) => void;
  onOpen: (name: string) => void;
  onDelete: (name: string) => void;
  onToggleStar: (name: string, current: boolean) => void;
}

// One page row: a leading star toggle + page icon, the name (click → page), the
// last-modified time, and a hover-revealed delete (mirrors the DailyTaskPane row
// affordances). The star floats the page to the top under the star-on-top toggle.
function WikiRow({
  page,
  elemRef,
  onOpen,
  onDelete,
  onToggleStar,
}: WikiRowProps) {
  const confirm = useConfirm();
  return (
    <li
      ref={elemRef}
      className="group flex items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100"
    >
      <StarButton
        on={page.starred}
        onToggle={() => onToggleStar(page.name, page.starred)}
      />
      <FileText size={15} className="shrink-0 text-slate-400" />
      <button
        type="button"
        onClick={() => onOpen(page.name)}
        title={page.name}
        className="min-w-0 cursor-pointer truncate text-left text-sm text-slate-700 hover:text-slate-900 hover:underline"
      >
        {page.name}
      </button>
      {/* Copy button sits right beside the title, so its position tracks the
          title length rather than pinning to the right edge. */}
      <CopyTextButton
        getText={() => page.name}
        label="Copy title"
        size={13}
        className="grid size-6 place-items-center p-0 opacity-0 transition-opacity group-hover:opacity-100"
      />
      {/* Spacer pushes the timestamp + delete to the right edge. */}
      <div className="flex-1" />
      <time
        className="shrink-0 text-xs text-slate-400 tabular-nums"
        title={`Last modified ${formatDate(page.updatedAt)}`}
      >
        {formatDate(page.updatedAt)}
      </time>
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
