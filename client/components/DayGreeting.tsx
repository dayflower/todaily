import {
  CheckCircle2,
  FileText,
  Hourglass,
  Sunrise,
  Sunset,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { localDayKey } from "../domain/util";
import type { ExportSummary, SessionState } from "../store/types";

interface Props {
  session: SessionState;
  /** The most recent EOD's summary (worked time + done-today stats), or null. */
  summary: ExportSummary | null;
  /** Open a fresh working-day session (the empty-state button). */
  onStartDay: () => void;
  /** Undo the most recent end-of-day (post-EOD card only). */
  onUndo: () => void;
}

// "1h 23m" / "45m" / "0m" from a minute count.
function formatWorked(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// Wiki titles shown inline before collapsing the rest into "+N more".
const WIKI_PREVIEW = 5;

// One stat line in the wrap-up card: an icon + a short sentence.
function Stat({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-600">
      <span className="text-primary-500">{icon}</span>
      {children}
    </p>
  );
}

// The empty-state greeting for the activity log, shown only
// when the timeline is empty. Two faces:
//   - just-after-EOD (`canUndoEndOfDay`): a wrap-up card with the worked time, the
//     day's done-today stats, an Undo, and a `Start day` that stays disabled until
//     the day rolls over;
//   - morning (`startedAt == null`): a greeting with `Start day`.
// (When a session is started but has no activity yet, App passes no greeting and
// the plain "No activity yet." shows instead.)
export function DayGreeting({ session, summary, onStartDay, onUndo }: Props) {
  const startDisabled =
    session.lastSessionDay !== null &&
    localDayKey(new Date()) === session.lastSessionDay;

  const startButton = (
    <button
      type="button"
      onClick={onStartDay}
      disabled={startDisabled}
      className="flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:cursor-not-allowed disabled:bg-slate-300"
    >
      <Sunrise size={16} /> Start day
    </button>
  );

  if (session.canUndoEndOfDay) {
    const wikiTitles = summary?.createdWikiTitles ?? [];
    const wikiShown = wikiTitles.slice(0, WIKI_PREVIEW);
    const wikiMore = wikiTitles.length - wikiShown.length;
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <Sunset size={32} className="text-primary-500" />
          <p className="text-lg font-semibold text-slate-700">
            That's a wrap for today.
          </p>
          {summary?.workedMinutes != null && (
            <p className="text-sm text-slate-500">
              You worked {formatWorked(summary.workedMinutes)}.
            </p>
          )}
          {summary && (
            <div className="mt-1 flex flex-col items-start gap-1.5 text-left">
              <Stat icon={<CheckCircle2 size={15} />}>
                Completed{" "}
                <b className="font-semibold">{summary.doneTaskCount}</b>{" "}
                {summary.doneTaskCount === 1 ? "task" : "tasks"}.
              </Stat>
              {summary.doneDailyTaskCount > 0 && (
                <Stat icon={<Users size={15} />}>
                  Wrapped up{" "}
                  <b className="font-semibold">{summary.doneDailyTaskCount}</b>{" "}
                  {summary.doneDailyTaskCount === 1
                    ? "daily-task"
                    : "dailyTasks"}
                  .
                </Stat>
              )}
              {summary.longestDone && summary.longestDone.days >= 1 && (
                <Stat icon={<Hourglass size={15} />}>
                  Finally closed out “{summary.longestDone.title}” —{" "}
                  <b className="font-semibold">{summary.longestDone.days}</b>{" "}
                  {summary.longestDone.days === 1 ? "day" : "days"} in the
                  making.
                </Stat>
              )}
              {wikiShown.length > 0 && (
                <Stat icon={<FileText size={15} />}>
                  <span>
                    New wiki:{" "}
                    {wikiShown.map((t, i) => (
                      <span key={t}>
                        {i > 0 && ", "}
                        <b className="font-semibold">{t}</b>
                      </span>
                    ))}
                    {wikiMore > 0 && `, +${wikiMore} more`}
                  </span>
                </Stat>
              )}
            </div>
          )}
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={onUndo}
              className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-primary-600 hover:bg-primary-100"
            >
              <Sunrise size={16} /> Undo end of day
            </button>
            {startButton}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid h-full place-items-center px-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <Sunrise size={32} className="text-primary-500" />
        <p className="text-lg font-semibold text-slate-700">Good morning.</p>
        <p className="text-sm text-slate-500">Ready when you are.</p>
        <div className="mt-1">{startButton}</div>
      </div>
    </div>
  );
}
