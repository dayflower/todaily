// Standalone Wiki page file IO (SPEC#wiki).
//
// A wiki page is a Markdown file at `wiki/<slug(name)>.md` (a `/` in the name
// nests — see `vault.wikiPath`). The on-disk format is owned by
// `client/domain/wikiMarkdown.ts`: a page with no tags/comments is its `body`
// verbatim (no Todaily frontmatter — pristine and Obsidian-clean, the filename is
// the identity like an Obsidian note); tags/comments add a `tags:` frontmatter
// line and a trailing `## Comments` section. Any foreign frontmatter a note
// carries (e.g. authored in Obsidian) is preserved — Todaily only ever manages
// the `tags:` line and the comments section.

import type { WikiPage } from "../../client/domain/types";
import { parseWiki, serializeWiki } from "../../client/domain/wikiMarkdown";
import type { WikiRef } from "../../client/store/types";
import type { Blobs } from "./blobs";
import type { Vault } from "./vault";

// Write (or overwrite) a wiki page's file. Nested subdirs (from a `dir/name`)
// are handled by the backend's write.
export async function writeWikiFile(
  blobs: Blobs,
  vault: Vault,
  page: WikiPage,
): Promise<void> {
  await blobs.write(vault.wikiPath(page.name), serializeWiki(page));
}

// Read the wiki page for `name`, or null if there is no file. `name` is echoed
// back from the request (the filename is canonical, so two display-names that
// slug to the same file share storage — an accepted limitation, matching how
// Obsidian filenames can't hold those chars).
export async function readWikiByName(
  blobs: Blobs,
  vault: Vault,
  name: string,
): Promise<WikiPage | null> {
  const raw = await blobs.read(vault.wikiPath(name));
  return raw === null ? null : parseWiki(name, raw);
}

// Derive a page name from a wiki file's key: drop the `wiki/` prefix and the
// trailing `.md`. Keys are already forward-slash, so the Obsidian-style `/`
// nesting that `vault.wikiPath` consumes survives unchanged — navigating to the
// returned name resolves back to this same file (slugs are idempotent on
// already-clean names).
function nameFromKey(key: string): string {
  return key.replace(/^wiki\//, "").replace(/\.md$/i, "");
}

// List every wiki page in the vault (SPEC#wiki Wiki index): a scan of
// `wiki/**/*.md` returning each page's name (from its key), `updatedAt` (the list
// entry's mtime), and `starred` (its `starred:` frontmatter). The star flag lives
// inside the file, so — unlike a name/mtime-only listing — this reads and parses
// each page (via `scanWikiFiles`) so the index can float starred pages to the top.
// One read per file, acceptable for a personal vault (same cost the tag scans
// already pay). Empty when `wiki/` is absent. Left unsorted (the renderer orders
// by recent / name / starred).
export async function listWikiFiles(
  blobs: Blobs,
  vault: Vault,
): Promise<WikiRef[]> {
  return (await scanWikiFiles(blobs, vault)).map(({ name, mtime, page }) => ({
    name,
    updatedAt: mtime.toISOString(),
    starred: page.starred === true,
  }));
}

// Read every wiki page under `wiki/**/*.md`, parsing each file's body. Shared by
// the two content-reading scans below (tag search + tag collection); unlike
// `listWikiFiles` they need each page's content — its tags live in the body, not
// the key/mtime — so this is the heavier scan (one read per file), acceptable
// for a personal vault. Blobs that raced with a delete are skipped rather than
// failing the whole scan. Empty when `wiki/` is absent.
async function scanWikiFiles(
  blobs: Blobs,
  vault: Vault,
): Promise<{ name: string; mtime: Date; page: WikiPage }[]> {
  const out: { name: string; mtime: Date; page: WikiPage }[] = [];
  for (const entry of await blobs.list(`${vault.wikiDir()}/`)) {
    if (!entry.key.endsWith(".md")) continue;
    const raw = await blobs.read(entry.key);
    if (raw === null) continue; // raced with a delete
    const name = nameFromKey(entry.key);
    out.push({ name, mtime: entry.mtime, page: parseWiki(name, raw) });
  }
  return out;
}

// Cross-cutting tag search over the wiki (SPEC#tags): keep the pages whose
// `tags:` frontmatter includes `tag` (case-insensitive). Returns the same
// lightweight `WikiRef`s (name + mtime) the index uses, so the renderer reuses
// its row UI.
export async function searchWikiFilesByTag(
  blobs: Blobs,
  vault: Vault,
  tag: string,
): Promise<WikiRef[]> {
  const want = tag.toLowerCase();
  return (await scanWikiFiles(blobs, vault))
    .filter(({ page }) => page.tags.some((t) => t.toLowerCase() === want))
    .map(({ name, mtime, page }) => ({
      name,
      updatedAt: mtime.toISOString(),
      starred: page.starred === true,
    }));
}

// Collect every wiki page's tags for the Tags index (SPEC#tags): one `string[]`
// per page (its `tags:` frontmatter, possibly empty); the caller aggregates the
// counts. Empty when `wiki/` is absent.
export async function collectWikiTags(
  blobs: Blobs,
  vault: Vault,
): Promise<string[][]> {
  return (await scanWikiFiles(blobs, vault)).map(({ page }) => page.tags);
}

// Rename `from` → `page.name`, writing `page` at the new slug. The slug is the
// file identity, so the move is: write the new file, then drop the old one.
// When both names slug to the same file (a display-only change, or a slug
// collision), there is no move — just overwrite. To avoid silently clobbering a
// different existing page, a move onto an already-present target is refused
// (`wiki-rename-conflict`) — the renderer surfaces this so the user can pick
// another name.
export async function renameWikiFile(
  blobs: Blobs,
  vault: Vault,
  from: string,
  page: WikiPage,
): Promise<void> {
  const src = vault.wikiPath(from);
  const dest = vault.wikiPath(page.name);
  if (src === dest) {
    await writeWikiFile(blobs, vault, page);
    return;
  }
  if (await blobs.stat(dest)) throw new Error("wiki-rename-conflict");
  await writeWikiFile(blobs, vault, page);
  // Best effort — the old file may never have existed (never saved); `remove`
  // is a no-op on absent, leaving no stale duplicate.
  await blobs.remove(src);
}

// Delete a wiki page's file. No-op if it doesn't exist (a never-saved page).
export async function removeWikiFile(
  blobs: Blobs,
  vault: Vault,
  name: string,
): Promise<void> {
  await blobs.remove(vault.wikiPath(name));
}
