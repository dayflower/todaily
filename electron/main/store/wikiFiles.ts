// Standalone Wiki page file IO (SPEC §6.7).
//
// A wiki page is a Markdown file at `wiki/<slug(name)>.md` (a `/` in the name
// nests — see `vault.wikiPath`). The on-disk format is owned by
// `client/domain/wikiMarkdown.ts`: a page with no tags/comments is its `body`
// verbatim (no Todaily frontmatter — pristine and Obsidian-clean, the filename is
// the identity like an Obsidian note); tags/comments add a `tags:` frontmatter
// line and a trailing `## Comments` section. Any foreign frontmatter a note
// carries (e.g. authored in Obsidian) is preserved — Todaily only ever manages
// the `tags:` line and the comments section.

import { access, readdir, readFile, stat, unlink } from "node:fs/promises";
import { join, sep } from "node:path";
import type { WikiPage } from "../../../client/domain/types";
import { parseWiki, serializeWiki } from "../../../client/domain/wikiMarkdown";
import type { WikiRef } from "../../../client/store/types";
import { atomicWrite } from "./atomicWrite";
import type { Vault } from "./vault";

// Write (or overwrite) a wiki page's file. mkdir (incl. any nested subdirs from a
// `dir/name`) is handled by atomicWrite.
export async function writeWikiFile(
  vault: Vault,
  page: WikiPage,
): Promise<void> {
  await atomicWrite(vault.wikiPath(page.name), serializeWiki(page));
}

// Read the wiki page for `name`, or null if there is no file. `name` is echoed
// back from the request (the filename is canonical, so two display-names that
// slug to the same file share storage — an accepted limitation, matching how
// Obsidian filenames can't hold those chars).
export async function readWikiByName(
  vault: Vault,
  name: string,
): Promise<WikiPage | null> {
  try {
    const raw = await readFile(vault.wikiPath(name), "utf8");
    return parseWiki(name, raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

// Derive a page name from a wiki file's path relative to `wiki/`: drop the
// trailing `.md` and present directory separators as the Obsidian-style `/`
// nesting that `vault.wikiPath` consumes — so navigating to the returned name
// resolves back to this same file (slugs are idempotent on already-clean names).
function nameFromRelPath(rel: string): string {
  return rel.replace(/\.md$/i, "").split(sep).join("/");
}

// List every wiki page in the vault (SPEC §6.7 Wiki index): a recursive scan of
// `wiki/**/*.md` returning each page's name (from its path) and `updatedAt` (file
// mtime). The body is NOT read — only the directory listing + a `stat` per file —
// so the scan stays cheap for a large vault. Empty when `wiki/` is absent. Left
// unsorted (the renderer orders by recent / name).
export async function listWikiFiles(vault: Vault): Promise<WikiRef[]> {
  const dir = vault.wikiDir();
  let entries: string[];
  try {
    entries = await readdir(dir, { recursive: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
  const refs: WikiRef[] = [];
  for (const rel of entries) {
    if (!rel.endsWith(".md")) continue;
    try {
      const s = await stat(join(dir, rel));
      if (!s.isFile()) continue; // recursive readdir also yields directories
      refs.push({
        name: nameFromRelPath(rel),
        updatedAt: s.mtime.toISOString(),
      });
    } catch {
      // Raced with a delete, or unreadable — skip rather than fail the whole list.
    }
  }
  return refs;
}

// Cross-cutting tag search over the wiki (SPEC §6.8): a recursive `wiki/**/*.md`
// scan that reads each page and keeps those whose `tags:` frontmatter includes
// `tag` (case-insensitive). Unlike `listWikiFiles` this must read every file (a
// page's tags live in its content, not its path/mtime), so it is the heavier of
// the two — acceptable for a personal vault. Returns the same lightweight
// `WikiRef`s (name + mtime) the index uses, so the renderer reuses its row UI.
export async function searchWikiFilesByTag(
  vault: Vault,
  tag: string,
): Promise<WikiRef[]> {
  const want = tag.toLowerCase();
  const dir = vault.wikiDir();
  let entries: string[];
  try {
    entries = await readdir(dir, { recursive: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
  const refs: WikiRef[] = [];
  for (const rel of entries) {
    if (!rel.endsWith(".md")) continue;
    const abs = join(dir, rel);
    try {
      const s = await stat(abs);
      if (!s.isFile()) continue;
      const name = nameFromRelPath(rel);
      const page = parseWiki(name, await readFile(abs, "utf8"));
      if (page.tags.some((t) => t.toLowerCase() === want)) {
        refs.push({ name, updatedAt: s.mtime.toISOString() });
      }
    } catch {
      // Raced with a delete, or unreadable — skip rather than fail the search.
    }
  }
  return refs;
}

// Collect every wiki page's tags for the Tags index (SPEC §6.8): a recursive
// `wiki/**/*.md` scan returning one `string[]` per page (its `tags:` frontmatter,
// possibly empty). Like `searchWikiFilesByTag` this reads every file; the caller
// aggregates the counts. Empty when `wiki/` is absent.
export async function collectWikiTags(vault: Vault): Promise<string[][]> {
  const dir = vault.wikiDir();
  let entries: string[];
  try {
    entries = await readdir(dir, { recursive: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw err;
  }
  const out: string[][] = [];
  for (const rel of entries) {
    if (!rel.endsWith(".md")) continue;
    const abs = join(dir, rel);
    try {
      const s = await stat(abs);
      if (!s.isFile()) continue;
      const page = parseWiki(nameFromRelPath(rel), await readFile(abs, "utf8"));
      out.push(page.tags);
    } catch {
      // Raced with a delete, or unreadable — skip rather than fail the scan.
    }
  }
  return out;
}

// Rename `from` → `page.name`, writing `page` at the new slug. The slug is the
// file identity, so the move is: write the new file, then drop the old one.
// When both names slug to the same file (a display-only change, or a slug
// collision), there is no move — just overwrite. To avoid silently clobbering a
// different existing page, a move onto an already-present target is refused
// (`wiki-rename-conflict`) — the renderer surfaces this so the user can pick
// another name.
export async function renameWikiFile(
  vault: Vault,
  from: string,
  page: WikiPage,
): Promise<void> {
  const src = vault.wikiPath(from);
  const dest = vault.wikiPath(page.name);
  if (src === dest) {
    await writeWikiFile(vault, page);
    return;
  }
  try {
    await access(dest);
    throw new Error("wiki-rename-conflict");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  await writeWikiFile(vault, page);
  try {
    await unlink(src);
  } catch {
    // Best effort — the old file may never have existed (never saved); a failed
    // unlink leaves a stale duplicate that still resolves by its own name.
  }
}

// Delete a wiki page's file. No-op if it doesn't exist (a never-saved page).
export async function removeWikiFile(
  vault: Vault,
  name: string,
): Promise<void> {
  try {
    await unlink(vault.wikiPath(name));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}
