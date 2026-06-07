import type { ActiveHorizon, Size, Status } from "../domain/types";

// Tailwind class fragments per status, kept in one place so the list and
// kanban views stay visually consistent.
export const STATUS_STYLE: Record<
  Status,
  { dot: string; chip: string; column: string }
> = {
  inbox: {
    dot: "bg-slate-400",
    chip: "bg-slate-100 text-slate-600",
    column: "border-slate-300",
  },
  ongoing: {
    dot: "bg-sky-500",
    chip: "bg-sky-100 text-sky-700",
    column: "border-sky-400",
  },
  doing: {
    dot: "bg-violet-500",
    chip: "bg-violet-100 text-violet-700",
    column: "border-violet-500",
  },
  waiting: {
    dot: "bg-amber-500",
    chip: "bg-amber-100 text-amber-700",
    column: "border-amber-400",
  },
  done: {
    dot: "bg-emerald-500",
    chip: "bg-emerald-100 text-emerald-700",
    column: "border-emerald-400",
  },
};

// Column accents for the horizon board — a monochrome urgency ramp (closest
// horizon darkest) so they read as one axis and don't clash with the colored
// status pills sitting inside each row.
// Active horizons only — `archived` has no board column (it's a read-only view).
export const HORIZON_STYLE: Record<ActiveHorizon, { column: string }> = {
  today: { column: "border-slate-700" },
  week: { column: "border-slate-400" },
  someday: { column: "border-slate-200" },
};

export const SIZE_LABEL: Record<NonNullable<Size>, string> = {
  XS: "XS",
  S: "S",
  M: "M",
  L: "L",
  XL: "XL",
  XXL: "XXL",
};

// The mock pretends "now" is the IDEA's reference date so the relative ages of
// the seed data stay stable regardless of when you run it.
const NOW = new Date("2026-06-04T12:00:00+09:00");

export function daysSince(iso: string): number {
  const then = new Date(iso);
  const diffMs = NOW.getTime() - then.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export function ageLabel(iso: string): string {
  const d = daysSince(iso);
  if (d <= 0) return "today";
  return `${d}d ago`;
}

// Absolute timestamp to the minute, e.g. "2026-02-23 12:22". Uses the authored
// ISO prefix directly so it stays timezone-stable (no Date() conversion drift).
export function formatDate(iso: string): string {
  return iso.slice(0, 16).replace("T", " ");
}

// Time of day to the minute, e.g. "12:22". The activity-log timeline prefixes
// each entry with this (PLAN-ACTIVITY D2). Slices the ISO directly like
// `formatDate`, so it stays timezone-stable.
export function formatTime(iso: string): string {
  return iso.slice(11, 16);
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
