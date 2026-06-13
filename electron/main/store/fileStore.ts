// JSON persistence for the `ipc` mode (PLAN-ELECTRON Phase 4, SPEC §6.2).
//
// One namespaced blob (`{ items, logs, meetings, notes }`) lives in a single
// file. The store loads it on start, the service mutates it in memory, and this
// writes it back. Writes are:
//   - atomic — serialize to `<path>.tmp`, fsync, then `rename` over `<path>`, so
//     a crash mid-write never leaves a half-written `data.json` (rename is atomic
//     on the same filesystem);
//   - debounced — bursts of edits collapse into one write after a quiet window.
//
// There is no schema version or migration: the latest shape is the only truth.
// A breaking change means recreating the data, not migrating it — so `load`
// trusts whatever it parses and a corrupt file is a hard error.
//
// Pure Node (fs only); shares the blob shape with the future `local` demo (§6.4).

import { readFile } from "node:fs/promises";
import type {
  LogEntry,
  MeetingItem,
  TaskItem,
} from "../../../client/domain/types";
import { atomicWrite } from "./atomicWrite";

// The on-disk shape (SPEC §6.2). `logs` is the unified activity-log union (user
// + system entries) and `meetings` is the day-scoped right-pane list — both
// day-scoped, mirrored to the file tree and cleared by the EOD pipeline.
// Archived items live in the file tree, not in `items` (which is active only).
export interface PersistedBlob {
  items: TaskItem[];
  logs: LogEntry[];
  meetings: MeetingItem[];
  // The day's free-form Markdown document (PLAN-DAILY-NOTES, SPEC §3.7).
  // Day-scoped like `logs` / `meetings`: exported to the daily file and cleared
  // to "" at end-of-day.
  notes: string;
  // When the current working-day session started (ISO), or `null` before the
  // first activity (PLAN-WORKDAY §3.1). The working day is derived from this (not
  // `new Date()`), so end-of-day targets the session's day and the day-scoped
  // streams survive crossing midnight. Cleared at end-of-day with the streams.
  // No migration: a blob written before this field reads back as `null` (the
  // service defends a missing value with `?? null`).
  sessionStartedAt: string | null;
}

export function emptyBlob(): PersistedBlob {
  return {
    items: [],
    logs: [],
    meetings: [],
    notes: "",
    sessionStartedAt: null,
  };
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
    return JSON.parse(raw) as PersistedBlob;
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
