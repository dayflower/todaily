import { MarkdownEditor } from "./MarkdownEditor";

interface Props {
  /** The day's free-form Markdown document (PLAN-DAILY-NOTES §1.1). */
  value: string;
  /** Debounced autosave of the edited body (App round-trips to the store). */
  onChange: (body: string) => void;
}

// Local YYYY-MM-DD for the page title (display-only). The notes are day-scoped,
// so the heading just names today the way an Obsidian daily note would.
function todayLabel(): string {
  const d = new Date();
  const y = d.getFullYear();
  const mo = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${mo}-${day}`;
}

// Full-page daily-notes view (Notion-style), modeled on MeetingPage: a fixed
// "Daily notes" header, today's date as the page title, and a borderless
// long-form Markdown body that fills the column (the only scrolling pane).
// Shown in place of the activity log while Notes mode is selected on the Rail —
// switching back to Todo on the Rail returns to the log, so there's no Back
// button here (the Rail toggle is the switcher).
export function DailyNotesPage({ value, onChange }: Props) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Fixed (non-scrolling) header naming the page — mirrors MeetingPage. */}
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-6 py-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Daily notes
        </span>
      </div>

      {/* Fixed title — today's date, like MeetingPage's meeting title. */}
      <h1 className="shrink-0 px-6 pt-6 pb-2 text-2xl font-semibold text-slate-800">
        {todayLabel()}
      </h1>

      {/* Body: the notes editor — the only scrolling pane. A borderless,
          document-style editor (Notion-like) rather than a labelled box. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        <MarkdownEditor
          value={value}
          onChange={onChange}
          bordered={false}
          minHeight="16rem"
          placeholder="Write up the day…"
          textClassName="text-base text-slate-700"
          // A longer debounce: each onChange persists the whole field.
          onChangeDebounceMs={600}
        />
      </div>
    </div>
  );
}
