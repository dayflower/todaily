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

import { open, readFile, rename } from "node:fs/promises";
import type { ItemEvent } from "../../../client/domain/events";
import type { Item, LogEntry } from "../../../client/domain/types";

// The current on-disk schema version. Bump it when the blob shape changes and
// add an upgrade step in `load`.
export const CURRENT_SCHEMA = 2 as const;

// The on-disk shape (SPEC §6.2). `schema` is the migration version; bump it when
// the shape changes and add an upgrade step in `load`. Schema 2 added the
// activity-log `logs[]` array (PLAN-ACTIVITY Phase B, SPEC §3.7 / §6.2).
export interface PersistedBlob {
  schema: typeof CURRENT_SCHEMA;
  items: Item[];
  events: ItemEvent[];
  logs: LogEntry[];
}

export function emptyBlob(): PersistedBlob {
  return { schema: CURRENT_SCHEMA, items: [], events: [], logs: [] };
}

// Upgrade a loaded blob to the current schema. This is a real migration step,
// not just a version flip: a schema-1 file predates the activity log, so it has
// no `logs` field — backfill it with an empty array. Anything that is neither a
// known nor an upgradable schema is a hard error (matching the "malformed = hard
// error" stance: surface it rather than silently discard data).
function migrate(
  blob: { schema: number } & Omit<Partial<PersistedBlob>, "schema">,
): PersistedBlob {
  switch (blob.schema) {
    case 1:
      // Schema 1 → 2: backfill the new activity-log array.
      return {
        schema: CURRENT_SCHEMA,
        items: blob.items ?? [],
        events: blob.events ?? [],
        logs: [],
      };
    case CURRENT_SCHEMA:
      return blob as PersistedBlob;
    default:
      throw new Error(`FileStore: unsupported schema ${blob.schema}`);
  }
}

// Atomic replace: write to a sibling temp file, flush it to disk, then rename it
// over the target. The rename is the only operation that touches `path`, and it
// is atomic, so readers see either the old file or the new one — never a partial.
async function atomicWrite(path: string, data: string): Promise<void> {
  const tmp = `${path}.tmp`;
  const handle = await open(tmp, "w");
  try {
    await handle.writeFile(data, "utf8");
    await handle.sync(); // fsync — durability before the rename
  } finally {
    await handle.close();
  }
  await rename(tmp, path);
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
