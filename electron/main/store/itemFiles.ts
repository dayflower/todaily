// Per-item Markdown file IO.
//
// Writes/reads the `todo/YYYYMM/<YYYYMMDD> <title>.md` files via the pure
// `serializeItem` / `parseItem` (client/domain/itemMarkdown.ts) over the `Blobs`
// abstraction. The `id` in frontmatter is canonical: on a title change the old
// slug file is removed before the new one is written (best effort), and a lookup
// can always recover a file by scanning for its id.

import { parseItem, serializeItem } from "../../../client/domain/itemMarkdown";
import type { TaskItem } from "../../../client/domain/types";
import type { Blobs } from "./blobs";
import type { Vault } from "./vault";

// Read the `id:` line out of a key's frontmatter without a full parse — cheap
// enough to scan a folder. Returns null if the blob is unreadable / id-less.
async function frontmatterId(
  blobs: Blobs,
  key: string,
): Promise<string | null> {
  const raw = await blobs.read(key);
  if (raw === null) return null;
  const m = /^---\n([\s\S]*?)\n---/.exec(raw);
  if (!m) return null;
  const line = m[1].split("\n").find((l) => l.startsWith("id: "));
  return line ? line.slice(4).trim() : null;
}

// Write (or refresh) an item's Markdown file. On a title change the slug — and
// thus the key — changes, so first drop any existing file for this id in the
// same month folder (best effort; a failed remove leaves a stale-named duplicate
// that still resolves by id on read).
export async function writeItemFile(
  blobs: Blobs,
  vault: Vault,
  item: TaskItem,
): Promise<void> {
  const target = vault.itemPath(item);
  for (const entry of await blobs.list(`${vault.itemMonthDir(item)}/`)) {
    if (entry.key === target || !entry.key.endsWith(".md")) continue;
    if ((await frontmatterId(blobs, entry.key)) === item.id) {
      await blobs.remove(entry.key);
    }
  }
  await blobs.write(target, serializeItem(item));
}

// Read + parse an item from a known vault-relative key (as stored in the
// archived index). Returns null if the file is missing.
export async function readItemFileByPath(
  blobs: Blobs,
  relPath: string,
): Promise<TaskItem | null> {
  const raw = await blobs.read(relPath);
  return raw === null ? null : parseItem(raw);
}

// Find a per-item file anywhere under `todo/` by its frontmatter id, returning
// its key or null. A full-tree scan — used as the fallback when a file's slug no
// longer matches and no index path is at hand. The archived index
// (`todo/archived.md`) sits beside the month folders and is skipped.
export async function findItemFileById(
  blobs: Blobs,
  vault: Vault,
  id: string,
): Promise<string | null> {
  const indexKey = vault.archivedIndexPath();
  for (const entry of await blobs.list("todo/")) {
    if (!entry.key.endsWith(".md") || entry.key === indexKey) continue;
    if ((await frontmatterId(blobs, entry.key)) === id) return entry.key;
  }
  return null;
}
