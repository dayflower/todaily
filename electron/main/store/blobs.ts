// Object-storage abstraction (notes/MULTI-TARGET.ja.md phase 3).
//
// One async interface keyed by vault-relative forward-slash keys — exactly the
// strings stored as links inside `archived.md` and produced by `Vault`. It is
// the single seam every vault writer/reader goes through, so the persistence
// layer can be backed by the local filesystem today and an S3-compatible object
// store later without touching the store logic above it.
//
// The contract is deliberately backend-agnostic:
//   - no rename — `write` is responsible for its own atomicity internally (fs
//     does temp→fsync→rename; S3 later does a single atomic PUT);
//   - no directories — listing is by key prefix, never a directory walk;
//   - `birthtime` is optional — S3 (and the in-memory double) have no creation
//     time, only a last-modified, so callers must tolerate `null`.
//
// `FsBlobs` inlines the same crash-safe write and "absent → soft result" reads
// the vault used before this abstraction (the standalone `atomicWrite` /
// `fsHelpers` modules still serve the local-only concerns outside the vault —
// `settings.json` and the slash-command directory scan).

import type { Stats } from "node:fs";
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
} from "node:fs/promises";
import { dirname, join, sep } from "node:path";

// A backend's metadata for a key. `mtime` is the only field every backend has
// (fs mtime / S3 LastModified). `birthtime` is fs-only — null when unknown.
export interface BlobStat {
  mtime: Date;
  birthtime: Date | null;
}

// One listed key plus its metadata, so callers (e.g. listWiki) avoid a second
// stat round-trip — fs fills it from the readdir+stat it already does.
export interface BlobEntry {
  key: string; // vault-relative, forward-slash
  mtime: Date;
  birthtime: Date | null;
}

export interface Blobs {
  // A human label for "where data lives" (fs: absolute root; later s3://...).
  readonly label: string;

  // Read a key's text, or null when absent.
  read(key: string): Promise<string | null>;

  // Write text to a key, atomically (see the file header for per-backend means).
  write(key: string, data: string): Promise<void>;

  // Delete a key. No-op when absent.
  remove(key: string): Promise<void>;

  // Metadata for a key, or null when absent.
  stat(key: string): Promise<BlobStat | null>;

  // List FILES (no directory pseudo-entries) under a vault-relative prefix
  // (e.g. "wiki/", "todo/202606/"), with metadata. Empty when nothing matches.
  list(prefix: string): Promise<BlobEntry[]>;
}

function isAbsent(err: unknown, codes: readonly string[]): boolean {
  return codes.includes((err as NodeJS.ErrnoException).code ?? "");
}

// Local-filesystem backend, rooted at an absolute directory. Keys are joined
// onto `root`; forward slashes in a key map to nested directories. Preserves the
// exact crash-safety and absent-is-soft semantics the store relied on before the
// abstraction existed, so the Electron `ipc` and Node `http` modes are
// byte-for-byte unchanged.
export class FsBlobs implements Blobs {
  constructor(private readonly root: string) {}

  get label(): string {
    return this.root;
  }

  private abs(key: string): string {
    return join(this.root, key);
  }

  async read(key: string): Promise<string | null> {
    try {
      return await readFile(this.abs(key), "utf8");
    } catch (err) {
      if (isAbsent(err, ["ENOENT"])) return null;
      console.warn(`FsBlobs.read(${key}) failed:`, err);
      throw err;
    }
  }

  // Crash-safe write: serialize to `<path>.tmp`, fsync, then `rename` over the
  // target. The rename is the only operation that touches the final path, and
  // rename is atomic on the same filesystem, so a reader sees the old file or the
  // new one — never a partial write.
  async write(key: string, data: string): Promise<void> {
    const path = this.abs(key);
    await mkdir(dirname(path), { recursive: true });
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

  async remove(key: string): Promise<void> {
    try {
      await unlink(this.abs(key));
    } catch (err) {
      if (isAbsent(err, ["ENOENT"])) return;
      throw err;
    }
  }

  async stat(key: string): Promise<BlobStat | null> {
    return toBlobStat(await this.statRaw(this.abs(key)));
  }

  private async statRaw(path: string): Promise<Stats | null> {
    try {
      return await stat(path);
    } catch (err) {
      if (isAbsent(err, ["ENOENT", "ENOTDIR"])) return null;
      console.warn(`FsBlobs.stat(${path}) failed:`, err);
      throw err;
    }
  }

  // Recursive readdir under the prefix's directory, keeping files only (the
  // recursive walk also yields directory entries) and reporting each as a
  // forward-slash key with its stat metadata. Empty when the directory is absent.
  async list(prefix: string): Promise<BlobEntry[]> {
    const dir = this.abs(prefix);
    let names: string[];
    try {
      names = await readdir(dir, { recursive: true });
    } catch (err) {
      if (isAbsent(err, ["ENOENT", "ENOTDIR"])) return [];
      console.warn(`FsBlobs.list(${prefix}) failed:`, err);
      throw err;
    }
    const norm = prefix.endsWith("/") ? prefix : `${prefix}/`;
    const out: BlobEntry[] = [];
    for (const rel of names) {
      const s = await this.statRaw(join(dir, rel));
      if (s === null || !s.isFile()) continue; // skip directories / races
      out.push({
        key: `${norm}${rel.split(sep).join("/")}`,
        mtime: s.mtime,
        birthtime: birthtimeOf(s),
      });
    }
    return out;
  }
}

// fs birthtime is unreliable on some filesystems (reported as 0 / epoch, or
// after mtime). Surface it only when it looks sane; null otherwise so callers
// fall back to mtime (matching the previous wiki-timestamp behavior).
function birthtimeOf(s: Stats): Date | null {
  const birth = s.birthtime.getTime();
  return birth > 0 && birth <= s.mtime.getTime() ? s.birthtime : null;
}

function toBlobStat(s: Stats | null): BlobStat | null {
  if (!s) return null;
  return { mtime: s.mtime, birthtime: birthtimeOf(s) };
}

// In-memory backend: the proof that the abstraction is genuinely swappable, and
// the workhorse for tests (no fs, no network, deterministic). Models an
// S3-style store: keys are flat, there is no creation time (`birthtime: null`),
// and `mtime` advances on every write.
export class MemoryBlobs implements Blobs {
  readonly label = "memory://";
  private readonly entries = new Map<string, { data: string; mtime: Date }>();
  // Monotonic clock so writes order deterministically without Date.now().
  private tick = 0;

  private now(): Date {
    this.tick += 1;
    return new Date(this.tick);
  }

  async read(key: string): Promise<string | null> {
    return this.entries.get(key)?.data ?? null;
  }

  async write(key: string, data: string): Promise<void> {
    this.entries.set(key, { data, mtime: this.now() });
  }

  async remove(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async stat(key: string): Promise<BlobStat | null> {
    const e = this.entries.get(key);
    return e ? { mtime: e.mtime, birthtime: null } : null;
  }

  async list(prefix: string): Promise<BlobEntry[]> {
    const norm = prefix.endsWith("/") ? prefix : `${prefix}/`;
    const out: BlobEntry[] = [];
    for (const [key, e] of this.entries) {
      if (key.startsWith(norm)) {
        out.push({ key, mtime: e.mtime, birthtime: null });
      }
    }
    return out;
  }
}
