// JSON persistence for the `ipc` / `http` modes (SPEC#persistence).
//
// One namespaced blob (`{ items, logs, meetings, notes }`) lives at a single
// `Blobs` key. The store loads it on start, the service mutates it in memory,
// and this writes it back. Writes are:
//   - atomic — the backend's `write` is atomic (fs: temp→fsync→rename, so a crash
//     mid-write never leaves a half-written `data.json`);
//   - debounced — bursts of edits collapse into one write after a quiet window.
//
// There is no schema version or migration: the latest shape is the only truth.
// A breaking change means recreating the data, not migrating it — so `load`
// trusts whatever it parses and a corrupt file is a hard error.
//
// Backend-agnostic (talks only to `Blobs`); shares the blob shape with the
// `local` demo (SPEC#storage).

import type {
  LogEntry,
  MeetingItem,
  TaskItem,
} from "../../../client/domain/types";
import type { Blobs } from "./blobs";

// The on-disk shape (SPEC#persistence). `logs` is the unified activity-log union (user
// + system entries) and `meetings` is the day-scoped right-pane list — both
// day-scoped, mirrored to the file tree and cleared by the EOD pipeline.
// Archived items live in the file tree, not in `items` (which is active only).
export interface PersistedBlob {
  items: TaskItem[];
  logs: LogEntry[];
  meetings: MeetingItem[];
  // The day's free-form Markdown document (SPEC#timeline).
  // Day-scoped like `logs` / `meetings`: exported to the daily file and cleared
  // to "" at end-of-day.
  notes: string;
  // When the current working-day session started (ISO), or `null` before the
  // first activity. The working day is derived from this (not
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
  private readonly blobs: Blobs;
  private readonly key: string;
  private readonly debounceMs: number;

  // Latest blob awaiting a write, plus the debounce timer and the in-flight
  // write promise. A single chain serializes writes so two flushes can't race
  // onto the same key.
  private pending: PersistedBlob | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(blobs: Blobs, key: string, debounceMs = 300) {
    this.blobs = blobs;
    this.key = key;
    this.debounceMs = debounceMs;
  }

  // Load the blob, or start empty if the key does not exist yet. A malformed
  // blob is a hard error — better to surface it than silently discard data.
  async load(): Promise<PersistedBlob> {
    const raw = await this.blobs.read(this.key);
    if (raw === null) return emptyBlob();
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
      this.blobs.write(this.key, JSON.stringify(blob, null, 2)),
    );
    return this.writing;
  }
}
