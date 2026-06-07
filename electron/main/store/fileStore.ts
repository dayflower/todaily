// JSON persistence for the `ipc` mode (PLAN-ELECTRON Phase 4, SPEC §6.2).
//
// One namespaced, versioned blob (`{ schema, items, events }`) lives in a single
// file. The store loads it on start, the service mutates it in memory, and this
// writes it back. Writes are:
//   - atomic — serialize to `<path>.tmp`, fsync, then `rename` over `<path>`, so
//     a crash mid-write never leaves a half-written `data.json` (rename is atomic
//     on the same filesystem);
//   - debounced — bursts of edits collapse into one write after a quiet window.
//
// Pure Node (fs only); shares the blob shape with the future `local` demo (§6.4).

import { readFile } from "node:fs/promises";
import type { ItemEvent } from "../../../client/domain/events";
import type { Item, LogEntry } from "../../../client/domain/types";
import { atomicWrite } from "./atomicWrite";

// The current on-disk schema version. Bump it when the blob shape changes and
// add an upgrade step in `load`. Schema 3 (PLAN-FILE-STORAGE) keeps the same
// structure but changes the invariant: `items` is **active only**, and `events`
// / `logs` are **today only** — archived items live in the Markdown file tree.
export const CURRENT_SCHEMA = 3 as const;

// The on-disk shape (SPEC §6.2). `schema` is the migration version. Structurally
// unchanged since schema 2 (`{ schema, items, events, logs }`); the schema-3 jump
// is *semantic* (archived items relocate out of `items` into the file tree), and
// that move is vault-aware so it lives in `TodoService`, not here — `migrate`
// only normalizes the byte/shape side (see `migrate`).
export interface PersistedBlob {
  schema: number;
  items: Item[];
  events: ItemEvent[];
  logs: LogEntry[];
}

export function emptyBlob(): PersistedBlob {
  // A fresh install has no archived items, so it is born at the current schema
  // — no relocation pending.
  return { schema: CURRENT_SCHEMA, items: [], events: [], logs: [] };
}

// Normalize a loaded blob's *shape* (not its semantics). A schema-1 file predates
// the activity log, so it has no `logs` field — backfill it (the original 1→2
// step). A schema-2 file passes through unchanged. **Neither is bumped to 3
// here**: the 2→3 jump relocates archived items into the file tree, which needs
// the vault, so `TodoService.open` does it and re-persists at schema 3. Keeping
// the loaded version (≤ 2) is the signal that relocation is still pending.
// Anything else is a hard error (surface it rather than silently discard data).
function migrate(
  blob: { schema: number } & Omit<Partial<PersistedBlob>, "schema">,
): PersistedBlob {
  switch (blob.schema) {
    case 1:
      // Schema 1 → 2 (shape only): backfill the activity-log array. Stays at 2
      // so the service still runs the archived-out relocation.
      return {
        schema: 2,
        items: blob.items ?? [],
        events: blob.events ?? [],
        logs: [],
      };
    case 2:
      return {
        schema: 2,
        items: blob.items ?? [],
        events: blob.events ?? [],
        logs: blob.logs ?? [],
      };
    case CURRENT_SCHEMA:
      return blob as PersistedBlob;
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
