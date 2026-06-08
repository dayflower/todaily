// JSON persistence for the `ipc` mode (PLAN-ELECTRON Phase 4, SPEC §6.2).
//
// One namespaced, versioned blob (`{ schema, items, logs, meetings }`) lives in
// a single file. The store loads it on start, the service mutates it in memory,
// and this writes it back. Writes are:
//   - atomic — serialize to `<path>.tmp`, fsync, then `rename` over `<path>`, so
//     a crash mid-write never leaves a half-written `data.json` (rename is atomic
//     on the same filesystem);
//   - debounced — bursts of edits collapse into one write after a quiet window.
//
// Pure Node (fs only); shares the blob shape with the future `local` demo (§6.4).

import { readFile } from "node:fs/promises";
import type { Item, LogEntry, Meeting } from "../../../client/domain/types";
import { atomicWrite } from "./atomicWrite";

// The current on-disk schema version. Bump it when the blob shape changes and
// add an upgrade step in `migrate`. Schema 3 (PLAN-FILE-STORAGE) kept the same
// structure but changed the invariant: `items` is **active only**, and the
// activity streams are **today only**. Schema 4 added the day-scoped
// `meetings[]`. Schema 5 (PLAN-UNIFIED-LOG) collapses the separate `events[]`
// (item-coupled `ItemEvent`s) into the unified `logs[]` union — `logs` now holds
// both **user** notes and **system** milestone lines — and **drops `events`**.
// Schema 6 renames the meeting `wiki` field to `notes` (it always held meeting
// notes, not a wiki link) and adds a `tags[]` field — both shape-only changes
// on `meetings[]`. Schema 7 (PLAN-DAILY-NOTES) adds the day-scoped, free-form
// `notes` string (the daily-notes document) — a shape-only backfill of `""`.
export const CURRENT_SCHEMA = 7 as const;

// The on-disk shape (SPEC §6.2). `schema` is the migration version. `logs`
// (schema 5) is the unified activity-log union (user + system entries) and
// `meetings` is the day-scoped right-pane list — both day-scoped, mirrored to
// the file tree and cleared by the EOD pipeline. The schema-3 jump is *semantic*
// (archived items relocate out of `items` into the file tree), and that move is
// vault-aware so it lives in `TodoService`, not here — `migrate` only normalizes
// the byte/shape side (see `migrate`).
export interface PersistedBlob {
  schema: number;
  items: Item[];
  logs: LogEntry[];
  meetings: Meeting[];
  // The day's free-form Markdown document (PLAN-DAILY-NOTES, SPEC §3.7).
  // Day-scoped like `logs` / `meetings`: exported to the daily file and cleared
  // to "" at end-of-day.
  notes: string;
}

export function emptyBlob(): PersistedBlob {
  // A fresh install has no archived items, so it is born at the current schema
  // — no relocation pending.
  return {
    schema: CURRENT_SCHEMA,
    items: [],
    logs: [],
    meetings: [],
    notes: "",
  };
}

// Tag a loaded `logs[]` toward the schema-5 union: every pre-5 entry was a
// user-authored note (the old user-only `LogEntry`), so backfill `kind: "user"`
// (plus the reserved `editedAt` / `deletedAt`) on any entry that lacks a `kind`.
// Entries that already carry a `kind` (a schema-5 file) pass through untouched.
function tagLogs(raw: unknown): LogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const e = entry as Record<string, unknown>;
    if (e.kind === "user" || e.kind === "system")
      return e as unknown as LogEntry;
    return {
      kind: "user",
      id: e.id as string,
      createdAt: e.createdAt as string,
      body: (e.body as string) ?? "",
      editedAt: (e.editedAt as string | null) ?? null,
      deletedAt: (e.deletedAt as string | null) ?? null,
    };
  });
}

// Bring pre-schema-6 meetings up to the schema-6 shape: rename the old `wiki`
// key to `notes` (pre-6 files stored the notes body under `wiki`) and backfill
// `tags: []`. Each row prefers an already-present `notes` (a schema-6 file passes
// through untouched) and falls back to `wiki` (then ""). Day-scoped meetings
// rarely outlive a day, but this preserves any in-flight notes/tags across the
// upgrade rather than dropping them.
function migrateMeetings(raw: unknown): Meeting[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((entry) => {
    const { wiki, notes, tags, ...rest } = entry as Record<string, unknown> & {
      wiki?: unknown;
      notes?: unknown;
      tags?: unknown;
    };
    return {
      ...rest,
      notes: (notes ?? wiki ?? "") as string,
      tags: Array.isArray(tags) ? (tags as string[]) : [],
    } as Meeting;
  });
}

// Normalize a loaded blob's *shape* (not its semantics). A schema-1 file predates
// the activity log, so it has no `logs` field — backfill it (the original 1→2
// step). **Schema-1/2 files are NOT bumped past 2 here**: the 2→3 jump relocates
// archived items into the file tree, which needs the vault, so `TodoService.open`
// does it and re-persists at the current schema. Keeping the loaded version (≤ 2)
// is the signal that relocation is still pending. Every case tags `logs` toward
// the schema-5 union (`tagLogs`) and **drops `events`** — the old item-coupled
// `ItemEvent[]` was day-scoped + pre-release, so discarding it on load is a
// documented, accepted loss (PLAN-UNIFIED-LOG §10). Anything else is a hard error
// (surface it rather than silently discard data).
function migrate(
  blob: { schema: number } & Omit<Partial<PersistedBlob>, "schema"> & {
      events?: unknown;
    },
): PersistedBlob {
  switch (blob.schema) {
    case 1:
      // Schema 1 → 2 (shape only): backfill the activity-log + meetings arrays.
      // Stays at 2 so the service still runs the archived-out relocation (which
      // bumps it the rest of the way to CURRENT_SCHEMA).
      return {
        schema: 2,
        items: blob.items ?? [],
        logs: [],
        meetings: [],
        notes: "",
      };
    case 2:
      return {
        schema: 2,
        items: blob.items ?? [],
        logs: tagLogs(blob.logs),
        meetings: [],
        notes: "",
      };
    case 3:
    case 4:
      // Schema 3/4 → CURRENT: a schema-≥3 file already had its archived items
      // relocated out, so no vault is needed. This is the union jump: tag every
      // existing `logs[]` entry as `kind: "user"`, drop the old `events[]`,
      // backfill the day-scoped `meetings[]`, and bring each meeting to the
      // schema-6 shape (`wiki` → `notes`, backfill `tags`). Bumps straight to the
      // current schema (the relocation guard in `TodoService` then short-circuits).
      return {
        schema: CURRENT_SCHEMA,
        items: blob.items ?? [],
        logs: tagLogs(blob.logs),
        meetings: migrateMeetings(blob.meetings),
        notes: blob.notes ?? "",
      };
    case 5:
      // Schema 5 → 6 (shape only): rename each meeting's `wiki` key to `notes`
      // and backfill `tags`. (Continues to 7 here — daily `notes` backfilled.)
      return {
        schema: CURRENT_SCHEMA,
        items: blob.items ?? [],
        logs: tagLogs(blob.logs),
        meetings: migrateMeetings(blob.meetings),
        notes: blob.notes ?? "",
      };
    case 6:
      // Schema 6 → 7 (shape only): backfill the day-scoped daily-notes document.
      return {
        schema: CURRENT_SCHEMA,
        items: blob.items ?? [],
        logs: tagLogs(blob.logs),
        meetings: migrateMeetings(blob.meetings),
        notes: blob.notes ?? "",
      };
    case CURRENT_SCHEMA:
      // Normalize meetings even at the current schema: `migrateMeetings` is
      // idempotent and backfills any missing `notes` / `tags`, so a file written
      // at an *earlier shape* of the same schema version (e.g. schema 6 before
      // `tags` was added) still loads with the full Meeting shape. The daily
      // `notes` is likewise defaulted in case it is absent.
      return {
        ...(blob as PersistedBlob),
        meetings: migrateMeetings(blob.meetings),
        notes: blob.notes ?? "",
      };
    default:
      throw new Error(`FileStore: unsupported schema ${blob.schema}`);
  }
}

export class FileStore {
  private readonly path: string;
  private readonly debounceMs: number;

  // Latest blob awaiting a write, plus the debounce timer and the in-flight
  // write promise. A single chain serializes writes so two flushes can't race
  // onto the same temp file.
  private pending: PersistedBlob | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(path: string, debounceMs = 300) {
    this.path = path;
    this.debounceMs = debounceMs;
  }

  // Load the blob, or start empty if the file does not exist yet. A malformed
  // file is a hard error — better to surface it than silently discard data.
  async load(): Promise<PersistedBlob> {
    let raw: string;
    try {
      raw = await readFile(this.path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return emptyBlob();
      throw err;
    }
    const blob = JSON.parse(raw) as { schema: number } & Omit<
      Partial<PersistedBlob>,
      "schema"
    >;
    return migrate(blob);
  }

  // Queue a write-through of `blob`, collapsing bursts into one disk write after
  // the debounce window. Returns immediately; use `flush()` to force/await it.
  save(blob: PersistedBlob): void {
    this.pending = blob;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, this.debounceMs);
  }

  // Write any pending blob now and await it (e.g. on app quit). No-op if nothing
  // is pending. Chained onto `writing` so concurrent calls serialize.
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending === null) return this.writing;
    const blob = this.pending;
    this.pending = null;
    this.writing = this.writing.then(() =>
      atomicWrite(this.path, JSON.stringify(blob, null, 2)),
    );
    return this.writing;
  }
}
