// Vault key factory.
//
// Resolves every entry in the Markdown file tree to a **vault-relative,
// forward-slash key** (no root, no leading slash) — the unit the `Blobs`
// abstraction is keyed by, and exactly the string stored as a link inside
// `archived.md`. A concrete root (a local directory, an S3 prefix) lives in the
// `Blobs` backend, not here, so the same `Vault` works for every backend.
//
// The layout pins each per-item file to its **creation month** (todo/YYYYMM/), so
// archive/restore never moves a file — it is index-only. `id` (frontmatter) is
// the canonical identity; the filename is a best-effort human label, so a title
// rename is tolerated (resolve by id on read). The filename is day-precision
// (YYYYMMDD <slug>), so two items created the same day with the same title share
// a key — the later write wins (single-user, same-day same-title is rare).
//
// Local time is used for path day-keys (matching `localDayKey` in timeline.ts);
// the ISO timestamps stored *inside* the file keep their original offset.

import type { DailyTask, TodoItem } from "../../client/domain/types";

function pad(n: number): string {
  return `${n}`.padStart(2, "0");
}

// Local-time calendar/clock parts of an ISO instant, for path components.
function localParts(iso: string): {
  year: string;
  month: string;
  day: string;
  stamp: string; // YYYYMMDD (creation local day)
} {
  const d = new Date(iso);
  const year = `${d.getFullYear()}`;
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const stamp = `${year}${month}${day}`;
  return { year, month, day, stamp };
}

// Local-time parts of a Date (for daily-log paths).
function dayParts(d: Date): { year: string; month: string; day: string } {
  return {
    year: `${d.getFullYear()}`,
    month: pad(d.getMonth() + 1),
    day: pad(d.getDate()),
  };
}

// Best-effort human-readable filename slug: replace path-illegal and control
// characters with a space, collapse runs, and trim. The `id` in frontmatter is
// the real identity, so a lossy slug is fine.
export function slug(title: string): string {
  const cleaned = title
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control chars from filenames is the point
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned === "" ? "untitled" : cleaned;
}

export class Vault {
  // The month folder a per-item file lives in (creation month, local time).
  itemMonthDir(item: TodoItem): string {
    const { year, month } = localParts(item.createdAt);
    return `todo/${year}${month}`;
  }

  // The Obsidian wikilink target for an item's per-item file: the filename stem
  // (no directory, no `.md` extension). Obsidian resolves `[[stem]]` by filename
  // across the whole vault, so the daily log can link an item without computing
  // a relative path back to its (creation-month-pinned) folder.
  itemLinkTarget(item: TodoItem): string {
    const { stamp } = localParts(item.createdAt);
    return `${stamp} ${slug(item.title)}`;
  }

  // todo/YYYYMM/<YYYYMMDD> <slug>.md (creation local day).
  itemPath(item: TodoItem): string {
    return `${this.itemMonthDir(item)}/${this.itemLinkTarget(item)}.md`;
  }

  archivedIndexPath(): string {
    return "todo/archived.md";
  }

  // The month folder a per-daily-task file lives in (creation month, local time) —
  // mirrors `itemMonthDir`, under `dailyTask/` instead of `todo/`.
  dailyTaskMonthDir(dailyTask: DailyTask): string {
    const { year, month } = localParts(dailyTask.createdAt);
    return `dailyTask/${year}${month}`;
  }

  // The Obsidian wikilink target (filename stem, no dir / `.md`) for a daily task's
  // file — lets the daily log link a daily task without a relative path.
  dailyTaskLinkTarget(dailyTask: DailyTask): string {
    const { stamp } = localParts(dailyTask.createdAt);
    return `${stamp} ${slug(dailyTask.title)}`;
  }

  // dailyTask/YYYYMM/<YYYYMMDD> <slug>.md (creation local day).
  dailyTaskPath(dailyTask: DailyTask): string {
    return `${this.dailyTaskMonthDir(dailyTask)}/${this.dailyTaskLinkTarget(dailyTask)}.md`;
  }

  // The standalone Wiki directory (SPEC#wiki).
  wikiDir(): string {
    return "wiki";
  }

  // <root>/wiki/<...dirs>/<file>.md. A `/` in the page name is a directory
  // separator (Obsidian-style nested pages): `subdir/foo` → `wiki/subdir/foo.md`.
  // Each path segment is slugged independently (so `/` survives as a separator
  // while other illegal chars within a segment are sanitized); empty segments
  // (leading/trailing/doubled slashes) are dropped. The slug is a lossy
  // human-readable filename — the canonical page name lives in the file's
  // frontmatter (resolve by name on read), so a slug collision is tolerated.
  wikiPath(name: string): string {
    const segments = name
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s !== "")
      .map((s) => slug(s));
    if (segments.length === 0) segments.push("untitled");
    return `${this.wikiDir()}/${segments.join("/")}.md`;
  }

  // The directory holding a given day's daily log.
  dailyDir(day: Date): string {
    const { year, month } = dayParts(day);
    return `daily/${year}${month}`;
  }

  // daily/YYYYMM/YYYYMMDD.md (local day).
  dailyPath(day: Date): string {
    const { year, month, day: d } = dayParts(day);
    return `${this.dailyDir(day)}/${year}${month}${d}.md`;
  }
}
