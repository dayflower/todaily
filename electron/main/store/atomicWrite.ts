// Crash-safe file write (PLAN-FILE-STORAGE cross-cutting "Atomicity").
//
// Write to a sibling temp file, fsync it, then `rename` it over the target. The
// rename is the only operation that touches `path`, and rename is atomic on the
// same filesystem, so a reader sees either the old file or the new one — never a
// partial write. Shared by every writer (the JSON blob, per-item files, the
// archived index, the daily log) so they are all crash-safe the same way.

import { mkdir, open, rename } from "node:fs/promises";
import { dirname } from "node:path";

export async function atomicWrite(path: string, data: string): Promise<void> {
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
