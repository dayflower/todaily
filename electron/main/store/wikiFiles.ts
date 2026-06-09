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

import { access, readFile, unlink } from "node:fs/promises";
import type { WikiPage } from "../../../client/domain/types";
import { parseWiki, serializeWiki } from "../../../client/domain/wikiMarkdown";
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
