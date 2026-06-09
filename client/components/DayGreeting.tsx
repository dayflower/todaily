import { Sunrise, Sunset } from "lucide-react";
import type { SessionState } from "../store/types";

interface Props {
  session: SessionState;
  /** Minutes worked this session, for the post-EOD "you worked" line. */
  workedMinutes: number | null;
  /** Open a fresh working-day session (the empty-state button). */
  onStartDay: () => void;
  /** Undo the most recent end-of-day (post-EOD card only). */
  onUndo: () => void;
}

// Local calendar-day key (YYYY-MM-DD), mirroring the store — to disable a
// same-day `Start day` until the working day has rolled over.
function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// "1h 23m" / "45m" / "0m" from a minute count.
function formatWorked(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// The empty-state greeting for the activity log (PLAN-WORKDAY §6), shown only
// when the timeline is empty. Two faces:
//   - just-after-EOD (`canUndoEndOfDay`): a wrap-up card with the worked time, an
//     Undo, and a `Start day` that stays disabled until the day rolls over;
//   - morning (`startedAt == null`): a greeting with `Start day`.
// (When a session is started but has no activity yet, App passes no greeting and
// the plain "No activity yet." shows instead.)
export function DayGreeting({
  session,
  workedMinutes,
  onStartDay,
  onUndo,
}: Props) {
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
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="flex flex-col items-center gap-3">
          <Sunset size={32} className="text-primary-500" />
          <p className="text-lg font-semibold text-slate-700">
            That's a wrap for today.
          </p>
          {workedMinutes != null && (
            <p className="text-sm text-slate-500">
              You worked {formatWorked(workedMinutes)}.
            </p>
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
