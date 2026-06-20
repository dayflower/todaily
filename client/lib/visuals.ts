import type { ActiveHorizon, Size, Status } from "../domain/types";
import { localDayKey } from "../domain/util";

// Tailwind class fragments per status, kept in one place so the list and
// kanban views stay visually consistent.
export const STATUS_STYLE: Record<
  Status,
  { dot: string; chip: string; column: string }
> = {
  // Amber keeps `inbox` clearly apart from the muted slate of `dropped`, which
  // otherwise reads as the same neutral grey.
  inbox: {
    dot: "bg-amber-500",
    chip: "bg-amber-100 text-amber-700",
    column: "border-amber-400",
  },
  ongoing: {
    dot: "bg-sky-500",
    chip: "bg-sky-100 text-sky-700",
    column: "border-sky-400",
  },
  doing: {
    dot: "bg-indigo-500",
    chip: "bg-indigo-100 text-indigo-700",
    column: "border-indigo-500",
  },
  waiting: {
    dot: "bg-fuchsia-500",
    chip: "bg-fuchsia-100 text-fuchsia-700",
    column: "border-fuchsia-400",
  },
  done: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-100 text-emerald-700",
    column: "border-emerald-400",
  },
  // Muted slate — `dropped` is terminal but not an accomplishment, so it reads as
  // greyed-out rather than the celebratory emerald of `done`.
  dropped: {
    dot: "bg-slate-400",
    chip: "bg-slate-200 text-slate-500",
    column: "border-slate-400",
  },
};

// Column accents for the horizon board — a monochrome urgency ramp (closest
// horizon darkest) so they read as one axis and don't clash with the colored
// status pills sitting inside each row.
// Active horizons only — `archived` has no board column (it's a read-only view).
// `cold` likewise has no column on the all-horizons board (it's its own
// icon-reached view, SPEC#layout); the entry exists only to keep this map total
// over ActiveHorizon.
export const HORIZON_STYLE: Record<ActiveHorizon, { column: string }> = {
  today: { column: "border-slate-700" },
  week: { column: "border-slate-400" },
  someday: { column: "border-slate-200" },
  cold: { column: "border-sky-300" },
};

export const SIZE_LABEL: Record<NonNullable<Size>, string> = {
  XS: "XS",
  S: "S",
  M: "M",
  L: "L",
  XL: "XL",
  XXL: "XXL",
};

// Midnight-UTC epoch for a YYYY-MM-DD key, so two day keys subtract to a whole
// number of days free of DST/timezone skew (the keys are already local-calendar).
function dayKeyEpoch(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

// Age in whole local calendar days: how many days the `iso` instant's local day
// lies before the reference day. `refDay` is the working-day anchor — the
// SOD-confirmed day (App passes `session.startedAt`'s local day, SPEC#persistence)
// so labels stay fixed across a long-running session; omit it to fall back to the
// wall-clock today. Calendar-day based, not a rolling 24h window: an item created
// at 23:00 yesterday reads "1d ago" at 01:00 today, not "today".
export function daysSince(iso: string, refDay?: string): number {
  const thenKey = localDayKey(new Date(iso));
  const refKey = refDay ?? localDayKey(new Date());
  const diffMs = dayKeyEpoch(refKey) - dayKeyEpoch(thenKey);
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export function ageLabel(iso: string, refDay?: string): string {
  const d = daysSince(iso, refDay);
  if (d <= 0) return "today";
  return `${d}d ago`;
}

// Local two-digit clock parts (HH, MM) for an instant. Timestamps are authored
// in UTC (`new Date().toISOString()`), so we convert to the host's local time
// here — matching the timeline's local-calendar-day scoping (timeline.ts).
function localHM(iso: string): { hh: string; mm: string } {
  const d = new Date(iso);
  return {
    hh: `${d.getHours()}`.padStart(2, "0"),
    mm: `${d.getMinutes()}`.padStart(2, "0"),
  };
}

// Absolute timestamp to the minute, e.g. "2026-02-23 12:22", in local time.
export function formatDate(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const mo = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  const { hh, mm } = localHM(iso);
  return `${y}-${mo}-${day} ${hh}:${mm}`;
}

// Time of day to the minute, e.g. "12:22", in local time. The activity-log
// timeline prefixes each entry with this.
export function formatTime(iso: string): string {
  const { hh, mm } = localHM(iso);
  return `${hh}:${mm}`;
}

// Absolute calendar day with weekday, e.g. "2026-02-23 (Mon)", in local time.
// The Comments pane prints this as a Slack-style separator at each day boundary,
// since a comment thread (unlike the day-scoped timeline) spans many days and
// the per-entry HH:MM gutter alone can't tell them apart.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const mo = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${mo}-${day} (${WEEKDAYS[d.getDay()]})`;
}

// First line of a task's detail, plus whether any further non-blank lines
// follow. List previews surface only this one line (collapsing the rest to an
// ellipsis), nudging the user to keep detail short and move long content to the
// full detail page.
export function detailFirstLine(text: string): {
  firstLine: string;
  hasMore: boolean;
} {
  const lines = text.split("\n");
  return {
    firstLine: lines[0],
    hasMore: lines.slice(1).some((line) => line.trim() !== ""),
  };
}
