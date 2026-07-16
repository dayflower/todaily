// Vault key factory.
//
// Resolves every entry in the Markdown file tree to a **vault-relative,
// forward-slash key** (no root, no leading slash) — the unit the `Blobs`
// abstraction is keyed by, and exactly the string stored as a link inside
// `archived.md`. A concrete root (a local directory, an S3 prefix) lives in the
// `Blobs` backend, not here, so the same `Vault` works for every backend.
//
// The layout pins each per-item file to its **creation-time date folder**
// (todo/<date>/, default `todo/YYYYMM/`), so archive/restore never moves a file —
// it is index-only. `id` (frontmatter) is the canonical identity; the filename is
// a best-effort human label, so a title rename is tolerated (resolve by id on
// read). The filename is day-precision (YYYYMMDD <slug>), so two items created the
// same day with the same title share a key — the later write wins (single-user,
// same-day same-title is rare).
//
// The date-folder granularity is user-configurable per top-level folder (none /
// YYYY / YYYYMM / YYYYMMDD, chosen independently for `todo/` and `daily/`, see
// `client/lib/splitGranularity.ts`). It is bound once at construction; a change
// takes effect on the next launch and does not move existing files (SPEC#persistence).
//
// Local time is used for path day-keys (matching `localDayKey` in timeline.ts);
// the ISO timestamps stored *inside* the file keep their original offset.

import type { TodoItem } from "../../client/domain/types";
import {
  DEFAULT_SPLIT,
  dateDir,
  type SplitGranularity,
} from "../../client/lib/splitGranularity";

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
  private readonly splits: { todo: SplitGranularity; daily: SplitGranularity };

  constructor(
    splits: { todo: SplitGranularity; daily: SplitGranularity } = {
      todo: DEFAULT_SPLIT,
      daily: DEFAULT_SPLIT,
    },
  ) {
    this.splits = splits;
  }

  // The date folder a per-item file lives in (creation-time local date). Under
  // the `none` granularity there is no date folder, so files sit under `todo/`.
  itemDir(item: TodoItem): string {
    const { year, month, day } = localParts(item.createdAt);
    const sub = dateDir(this.splits.todo, { year, month, day });
    return sub ? `todo/${sub}` : "todo";
  }

  // The Obsidian wikilink target for an item's per-item file: the filename stem
  // (no directory, no `.md` extension). Obsidian resolves `[[stem]]` by filename
  // across the whole vault, so the daily log can link an item without computing
  // a relative path back to its (creation-month-pinned) folder.
  itemLinkTarget(item: TodoItem): string {
    const { stamp } = localParts(item.createdAt);
    return `${stamp} ${slug(item.title)}`;
  }

  // todo/<date>/<YYYYMMDD> <slug>.md (creation local day; date folder per
  // the configured `todo` granularity, absent under `none`).
  itemPath(item: TodoItem): string {
    return `${this.itemDir(item)}/${this.itemLinkTarget(item)}.md`;
  }

  archivedIndexPath(): string {
    return "todo/archived.md";
  }

  // (Daily tasks have no per-task files — they are inlined into the daily log at
  // end of day, SPEC#daily-tasks.)

  // The standalone Wiki directory (SPEC#wiki).
  wikiDir(): string {
    return "wiki";
  }

  // <root>/wiki/<...dirs>/<file>.md. A `/` in the page name is a directory
  // separator (Obsidian-style nested pages): `subdir/foo` → `wiki/subdir/foo.md`.
  // Each path segment is slugged independently (so `/` survives as a separator
  // while other illegal chars within a segment are sanitized); empty and
  // traversal (`.` / `..`) segments are dropped, so a hostile page name like
  // `../../etc/x` can't escape the wiki directory (slug() does not strip `.`).
  // The blob layer re-asserts containment as defense-in-depth. The slug is a
  // lossy human-readable filename — the canonical page name lives in the file's
  // frontmatter (resolve by name on read), so a slug collision is tolerated.
  wikiPath(name: string): string {
    const segments = name
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s !== "" && s !== "." && s !== "..")
      .map((s) => slug(s));
    if (segments.length === 0) segments.push("untitled");
    return `${this.wikiDir()}/${segments.join("/")}.md`;
  }

  // The directory holding a given day's daily log (date folder per the configured
  // `daily` granularity, absent under `none` → files sit under `daily/`).
  dailyDir(day: Date): string {
    const { year, month, day: d } = dayParts(day);
    const sub = dateDir(this.splits.daily, { year, month, day: d });
    return sub ? `daily/${sub}` : "daily";
  }

  // daily/<date>/YYYYMMDD.md (local day; the filename stays day-precision
  // regardless of the folder granularity).
  dailyPath(day: Date): string {
    const { year, month, day: d } = dayParts(day);
    return `${this.dailyDir(day)}/${year}${month}${d}.md`;
  }
}
