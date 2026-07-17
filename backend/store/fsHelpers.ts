// Shared "absent → soft result" filesystem helpers (Phase 4 #6).
//
// The store's readers all share one shape: try a read, treat "the path isn't
// there" as an empty/soft result, and let anything else bubble up. Centralizing
// it here removes the per-call ENOENT/ENOTDIR try/catch that was duplicated
// across wikiFiles / itemFiles / archivedIndex / fileStore / service, and makes
// the "unexpected errors are observable" policy uniform: a missing path is soft,
// but any other error (EACCES, EIO, …) is logged and re-thrown rather than
// silently swallowed.

import type { Stats } from "node:fs";
import { readdir, stat } from "node:fs/promises";

// Whether an fs error means "the path is absent" (per the caller's code list).
// Exported so other fs-facing modules (e.g. FsBlobs) share one definition.
export function isAbsent(err: unknown, codes: readonly string[]): boolean {
  return codes.includes((err as NodeJS.ErrnoException).code ?? "");
}

// `stat`, or `null` when the path does not exist. Replaces the `access` +
// catch-all existence checks (their old "any error = absent" is tightened here:
// a non-ENOENT/ENOTDIR failure is surfaced, not treated as missing).
export async function statIfExists(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (err) {
    if (isAbsent(err, ["ENOENT", "ENOTDIR"])) return null;
    console.warn(`statIfExists(${path}) failed:`, err);
    throw err;
  }
}

// `readdir(dir, opts)`, or `[]` when the directory is absent / not a directory.
export async function readdirIfExists(
  dir: string,
  opts?: { recursive?: boolean },
): Promise<string[]> {
  try {
    return await readdir(dir, opts);
  } catch (err) {
    if (isAbsent(err, ["ENOENT", "ENOTDIR"])) return [];
    console.warn(`readdirIfExists(${dir}) failed:`, err);
    throw err;
  }
}
