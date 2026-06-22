// Low-level object-store seam.
//
// `Blobs` is the vault-relative abstraction the whole store talks to. For an
// object-store backend we deliberately split it one more layer: `ObjectStoreBlobs`
// (objectStoreBlobs.ts) implements `Blobs` but defers every actual network call to
// this `ObjectStore` — a minimal, SDK-agnostic interface over RAW object keys. The
// only `@aws-sdk/client-s3` knowledge lives in `AwsS3ObjectStore` (server/awsS3.ts
// — a server-only concern, kept out of this backend-neutral store layer),
// one `ObjectStore` implementation among possible others (a different SDK, a
// GCS/Azure client, a fake) — so swapping the SDK out means writing one new
// `ObjectStore`, never touching `ObjectStoreBlobs` or the store above it.
//
// The contract mirrors S3's primitives, not `Blobs`':
//   - keys are FULL object keys (already prefixed) — no vault concept here;
//   - `putText` is a single atomic PUT (no temp/rename — that is `Blobs`' job to
//     promise, and a single PUT satisfies it);
//   - `head` exposes an optional `etag` so a future `If-Match` optimistic-lock
//     pass (plan §4, deferred) can be added WITHOUT widening this interface;
//   - `delete` is idempotent (deleting an absent key is not an error).

// Metadata for one object. `mtime` is the last-modified time every backend has
// (S3 LastModified). `etag` is the opaque version token used for conditional
// writes later; null when the backend does not expose one.
export interface ObjectMeta {
  mtime: Date;
  etag: string | null;
}

// One listed object: its full key and last-modified time.
export interface ObjectEntry {
  key: string;
  mtime: Date;
}

export interface ObjectStore {
  // A human label for "where data lives" (e.g. s3://bucket/prefix).
  readonly label: string;

  // Read an object's text, or null when the key does not exist.
  getText(key: string): Promise<string | null>;

  // Write text to a key in a single atomic PUT, overwriting any existing object.
  putText(key: string, data: string): Promise<void>;

  // Delete a key. No-op when absent (idempotent, like S3 DeleteObject).
  delete(key: string): Promise<void>;

  // Metadata for a key, or null when absent.
  head(key: string): Promise<ObjectMeta | null>;

  // List every object whose key starts with `prefix` (a raw key prefix, not a
  // directory). Empty when nothing matches.
  list(prefix: string): Promise<ObjectEntry[]>;
}

// In-memory `ObjectStore`: the proof that `ObjectStoreBlobs` is genuinely backed by a
// swappable seam, and the workhorse for tests (no network, deterministic). Mirrors
// S3 semantics — flat keys, a monotonic last-modified, and an opaque etag that
// changes on every write so a future conditional-write test has something to key
// on. Lives here (not in the test file) alongside the interface it satisfies,
// matching how `MemoryBlobs` sits beside `Blobs` in blobs.ts.
export class MemoryObjectStore implements ObjectStore {
  readonly label = "memory-objects://";
  private readonly entries = new Map<
    string,
    { data: string; mtime: Date; etag: string }
  >();
  // Monotonic clock + version, so writes order deterministically and produce a
  // distinct etag without Date.now() / Math.random() (both unavailable here).
  private tick = 0;

  private bump(): { mtime: Date; etag: string } {
    this.tick += 1;
    return { mtime: new Date(this.tick), etag: `v${this.tick}` };
  }

  async getText(key: string): Promise<string | null> {
    return this.entries.get(key)?.data ?? null;
  }

  async putText(key: string, data: string): Promise<void> {
    const { mtime, etag } = this.bump();
    this.entries.set(key, { data, mtime, etag });
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async head(key: string): Promise<ObjectMeta | null> {
    const e = this.entries.get(key);
    return e ? { mtime: e.mtime, etag: e.etag } : null;
  }

  async list(prefix: string): Promise<ObjectEntry[]> {
    const out: ObjectEntry[] = [];
    for (const [key, e] of this.entries) {
      if (key.startsWith(prefix)) out.push({ key, mtime: e.mtime });
    }
    return out;
  }
}
