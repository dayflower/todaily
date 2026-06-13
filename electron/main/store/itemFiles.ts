// Per-item Markdown file IO (PLAN-FILE-STORAGE Phase 3.2).
//
// Writes/reads the `todo/YYYYMM/<YYYYMMDD> <title>.md` files via the pure
// `serializeItem` / `parseItem` (client/domain/itemMarkdown.ts) and the shared
// crash-safe `atomicWrite`. The `id` in frontmatter is canonical: on a title
// change the old slug file is removed before the new one is written (best
// effort), and a lookup can always recover a file by scanning for its id.

import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { parseItem, serializeItem } from "../../../client/domain/itemMarkdown";
import type { TaskItem } from "../../../client/domain/types";
import { atomicWrite } from "./atomicWrite";
import type { Vault } from "./vault";

// Read the `id:` line out of a file's frontmatter without a full parse — cheap
// enough to scan a folder. Returns null if the file is unreadable / id-less.
async function frontmatterId(absPath: string): Promise<string | null> {
  try {
    const raw = await readFile(absPath, "utf8");
    const m = /^---\n([\s\S]*?)\n---/.exec(raw);
    if (!m) return null;
    const line = m[1].split("\n").find((l) => l.startsWith("id: "));
    return line ? line.slice(4).trim() : null;
  } catch {
    return null;
  }
}

// List the `.md` files in a directory (absolute paths); empty if it is absent
// or not a directory (e.g. the `todo/archived.md` file sitting beside the month
// folders, which the flat-tree scan in `findItemFileById` walks past).
async function listMarkdown(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names.filter((n) => n.endsWith(".md")).map((n) => join(dir, n));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
}

// Write (or refresh) an item's Markdown file. mkdir is handled by atomicWrite.
// On a title change the slug — and thus the filename — changes, so first drop
// any existing file for this id in the same month folder (best effort; a failed
// unlink leaves a stale-named duplicate that still resolves by id on read).
export async function writeItemFile(
  vault: Vault,
  item: TaskItem,
): Promise<void> {
  const target = vault.itemPath(item);
  const monthDir = vault.itemMonthDir(item);
  for (const candidate of await listMarkdown(monthDir)) {
    if (candidate === target) continue;
    if ((await frontmatterId(candidate)) === item.id) {
      try {
        await unlink(candidate);
      } catch {
        // Best effort — the id in frontmatter keeps reads correct regardless.
      }
    }
  }
  await atomicWrite(target, serializeItem(item));
}

// Read + parse an item from a known vault-relative path (as stored in the
// archived index). Returns null if the file is missing.
export async function readItemFileByPath(
  vault: Vault,
  relPath: string,
): Promise<TaskItem | null> {
  try {
    const raw = await readFile(vault.resolve(relPath), "utf8");
    return parseItem(raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

// Find a per-item file anywhere under `todo/` by its frontmatter id, returning
// the absolute path or null. A full-tree scan — used as the fallback when a
// file's slug no longer matches and no index path is at hand.
export async function findItemFileById(
  vault: Vault,
  id: string,
): Promise<string | null> {
  const todoRoot = join(vault.root, "todo");
  let months: string[];
  try {
    months = await readdir(todoRoot);
  } catch {
    return null;
  }
  for (const month of months) {
    for (const file of await listMarkdown(join(todoRoot, month))) {
      if ((await frontmatterId(file)) === id) return file;
    }
  }
  return null;
}
