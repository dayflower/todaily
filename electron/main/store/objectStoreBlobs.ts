// `Blobs` backed by an `ObjectStore`.
//
// The thin, vendor-neutral adapter from the vault-relative `Blobs` interface down
// to the SDK-agnostic `ObjectStore` seam (objectStore.ts). It knows nothing about
// S3 or any SDK — the S3 specifics live solely in `AwsS3ObjectStore`
// (server/awsS3.ts).
// Named by its backend, like `FsBlobs` / `MemoryBlobs`: the backend here is "an
// object store", so any object store (AWS S3, a different S3 SDK, GCS, R2, a
// fake) plugs in by implementing `ObjectStore` — this file never changes.
//
// It does only three things:
//   - maps a vault-relative key to a full object key by prepending `prefix`
//     (so several adapters can share one bucket: data at "", vault at "vault/");
//   - satisfies `Blobs`' atomic-`write` promise with a single `putText` (an
//     object PUT is atomic per object — the fs temp→fsync→rename dance has no
//     analogue and needs none);
//   - reports `birthtime: null` always — object stores have no creation time,
//     only a last-modified, and callers already tolerate null (SPEC, wiki stamps).

import type { BlobEntry, BlobStat, Blobs } from "./blobs";
import type { ObjectStore } from "./objectStore";

export class ObjectStoreBlobs implements Blobs {
  // `prefix` is a raw key prefix prepended to every vault key. Empty by default;
  // pass e.g. "vault/" to namespace the Markdown tree away from data.json within
  // one bucket. Should end in "/" when non-empty (the caller's responsibility).
  constructor(
    private readonly store: ObjectStore,
    private readonly prefix = "",
  ) {}

  get label(): string {
    return this.prefix
      ? `${this.store.label}/${this.prefix}`
      : this.store.label;
  }

  // vault-relative key → full object key, and back (for listed keys).
  private objKey(key: string): string {
    return `${this.prefix}${key}`;
  }
  private blobKey(objKey: string): string {
    return objKey.slice(this.prefix.length);
  }

  read(key: string): Promise<string | null> {
    return this.store.getText(this.objKey(key));
  }

  // Single atomic PUT — see the file header for why this satisfies `Blobs`'
  // write-atomicity contract without a temp/rename step.
  write(key: string, data: string): Promise<void> {
    return this.store.putText(this.objKey(key), data);
  }

  remove(key: string): Promise<void> {
    return this.store.delete(this.objKey(key));
  }

  async stat(key: string): Promise<BlobStat | null> {
    const meta = await this.store.head(this.objKey(key));
    return meta ? { mtime: meta.mtime, birthtime: null } : null;
  }

  async list(prefix: string): Promise<BlobEntry[]> {
    const norm = prefix.endsWith("/") ? prefix : `${prefix}/`;
    const objs = await this.store.list(this.objKey(norm));
    return objs.map((o) => ({
      key: this.blobKey(o.key),
      mtime: o.mtime,
      birthtime: null,
    }));
  }
}
