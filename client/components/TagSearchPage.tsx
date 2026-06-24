import {
  ArrowLeft,
  Calendar,
  FileText,
  Hash,
  ListTodo,
  MessageSquare,
} from "lucide-react";
import type { ReactNode } from "react";
import { HORIZON_LABEL } from "../domain/types";
import { isMac } from "../lib/platform";
import { formatDate, formatTime } from "../lib/visuals";
import type { TagSearchResult } from "../store/types";
import { DailyTasksToggle } from "./DailyTasksToggle";

interface Props {
  /** The tag being searched (without `#`). */
  tag: string;
  /** Search results, or null while loading. */
  result: TagSearchResult | null;
  loading: boolean;
  onBack: () => void;
  onOpenItem: (id: string) => void;
  onOpenWiki: (name: string) => void;
  onOpenDailyTask: (id: string) => void;
  /** DailyTasks-pane visibility + toggle (hosted at the header's right edge off-mac). */
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}

// A fixed (non-scrolling) top bar mirroring DailyTaskPage/WikiListPage: a back
// button + a label. On macOS this lives in the unified titlebar (see TitleBar).
function Header({
  onBack,
  dailyTasksVisible,
  onToggleDailyTasks,
}: {
  onBack: () => void;
  dailyTasksVisible: boolean;
  onToggleDailyTasks: () => void;
}) {
  if (isMac) return null;
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-slate-200 px-6">
      <button
        type="button"
        onClick={onBack}
        className="flex cursor-pointer items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
      >
        <ArrowLeft size={16} /> Back
      </button>
      <span className="h-4 w-px bg-slate-300" />
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        Tag
      </span>
      <DailyTasksToggle
        visible={dailyTasksVisible}
        onToggle={onToggleDailyTasks}
        className="ml-auto"
      />
    </div>
  );
}

// Cross-cutting tag search results (SPEC#tags), reached by clicking a `#foo`
// token in any editor (`#/tag/:name`). Lists everything carrying the tag —
// active tasks, wiki pages, the day's daily tasks, and the day's log notes —
// grouped into labelled sections, each row linking to its own page. Tasks /
// dailyTasks / wiki match their structured `tags[]`; log notes match an inline
// `#tag` in their body (they have no structured tag field).
export function TagSearchPage({
  tag,
  result,
  loading,
  onBack,
  onOpenItem,
  onOpenWiki,
  onOpenDailyTask,
  dailyTasksVisible,
  onToggleDailyTasks,
}: Props) {
  const total = result
    ? result.items.length +
      result.wiki.length +
      result.dailyTasks.length +
      result.notes.length
    : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header
        onBack={onBack}
        dailyTasksVisible={dailyTasksVisible}
        onToggleDailyTasks={onToggleDailyTasks}
      />

      {/* Fixed title — the tag and the total hit count. */}
      <div className="flex shrink-0 items-center gap-2 px-6 pt-6 pb-3">
        <Hash size={22} className="shrink-0 text-cyan-600" />
        <h1 className="text-2xl font-semibold text-slate-800">{tag}</h1>
        {result && <span className="text-sm text-slate-400">{total}</span>}
      </div>

      {/* The only scrolling pane. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {loading || !result ? (
          <div className="px-2 text-sm text-slate-400">Searching…</div>
        ) : total === 0 ? (
          <div className="grid h-full place-items-center text-center text-slate-400">
            <p className="text-sm">
              Nothing tagged <span className="font-medium">#{tag}</span> yet.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <Section
              icon={<ListTodo size={14} />}
              label="Tasks"
              count={result.items.length}
            >
              {result.items.map((it) => (
                <Row
                  key={it.id}
                  title={it.title}
                  onOpen={() => onOpenItem(it.id)}
                  meta={HORIZON_LABEL[it.horizon]}
                />
              ))}
            </Section>

            <Section
              icon={<FileText size={14} />}
              label="Wiki"
              count={result.wiki.length}
            >
              {result.wiki.map((w) => (
                <Row
                  key={w.name}
                  title={w.name}
                  onOpen={() => onOpenWiki(w.name)}
                  meta={formatDate(w.updatedAt)}
                />
              ))}
            </Section>

            <Section
              icon={<Calendar size={14} />}
              label="Daily tasks"
              count={result.dailyTasks.length}
            >
              {result.dailyTasks.map((m) => (
                <Row
                  key={m.id}
                  title={m.title}
                  onOpen={() => onOpenDailyTask(m.id)}
                  meta={m.done ? "done" : undefined}
                />
              ))}
            </Section>

            <Section
              icon={<MessageSquare size={14} />}
              label="Notes"
              count={result.notes.length}
            >
              {result.notes.map((n) => (
                // Log notes have no page of their own, so the row is read-only:
                // a one-line snippet of the body + the time it was logged.
                <li
                  key={n.id}
                  className="flex items-baseline gap-2 rounded px-2 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-slate-700">
                    {firstLine(n.body)}
                  </span>
                  <time className="shrink-0 text-xs text-slate-400 tabular-nums">
                    {formatTime(n.createdAt)}
                  </time>
                </li>
              ))}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

// A labelled result group; renders nothing when empty so absent kinds don't add
// blank headers.
function Section({
  icon,
  label,
  count,
  children,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <section>
      <div className="flex items-center gap-1.5 px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
        {icon}
        {label}
        <span className="text-slate-300">{count}</span>
      </div>
      <ul className="space-y-0.5">{children}</ul>
    </section>
  );
}

// One clickable result row (mirrors the WikiListPage / DailyTaskPane rows): the
// title links to its page, with an optional right-aligned meta hint.
function Row({
  title,
  onOpen,
  meta,
}: {
  title: string;
  onOpen: () => void;
  meta?: string;
}) {
  return (
    <li className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-slate-100">
      <button
        type="button"
        onClick={onOpen}
        title={title}
        className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm text-slate-700 hover:text-slate-900 hover:underline"
      >
        {title}
      </button>
      {meta && (
        <span className="shrink-0 text-xs text-slate-400 tabular-nums">
          {meta}
        </span>
      )}
    </li>
  );
}

// The first non-empty line of a note body, for the read-only note row snippet.
function firstLine(body: string): string {
  for (const line of body.split("\n")) {
    const t = line.trim();
    if (t) return t;
  }
  return body.trim();
}
