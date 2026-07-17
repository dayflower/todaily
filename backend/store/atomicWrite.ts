// Crash-safe file write (cross-cutting "Atomicity").
//
// Write to a sibling temp file, fsync it, then `rename` it over the target. The
// rename is the only operation that touches `path`, and rename is atomic on the
// same filesystem, so a reader sees either the old file or the new one — never a
// partial write. Shared by every writer (the JSON blob, per-item files, the
// archived index, the daily log) so they are all crash-safe the same way.

import { constants as FS } from "node:fs";
import { mkdir, open, rename } from "node:fs/promises";
import { dirname } from "node:path";

export async function atomicWrite(path: string, data: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  // Open the temp file O_NOFOLLOW so a symlink pre-planted at the predictable
  // `<path>.tmp` path (e.g. via a synced vault) can't redirect the write onto a
  // file outside the target directory. O_NOFOLLOW is POSIX-only — absent (0) on
  // Windows, where it's a no-op; the final `rename` never follows symlinks anyway.
  const flags = FS.O_WRONLY | FS.O_CREAT | FS.O_TRUNC | (FS.O_NOFOLLOW ?? 0);
  const handle = await open(tmp, flags, 0o666);
  try {
    await handle.writeFile(data, "utf8");
    await handle.sync(); // fsync — durability before the rename
  } finally {
    await handle.close();
  }
  await rename(tmp, path);
}
