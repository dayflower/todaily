// Standalone Wiki page file IO (SPEC §6.7).
//
// A wiki page is a **plain Markdown file** at `wiki/<slug(name)>.md` (a `/` in
// the name nests — see `vault.wikiPath`). There is intentionally **no Todaily
// frontmatter**: the filename is the identity (like an Obsidian note), and the
// whole file content is the body. This keeps the files interoperable with an
// Obsidian vault rooted at the same place — Todaily writes nothing Obsidian
// wouldn't, and reads back whatever is there (including a note authored in
// Obsidian, frontmatter and all, preserved verbatim as the body).

import { readFile } from "node:fs/promises";
import type { WikiPage } from "../../../client/domain/types";
import { atomicWrite } from "./atomicWrite";
import type { Vault } from "./vault";

// Write (or overwrite) a wiki page's file — just its Markdown body. mkdir (incl.
// any nested subdirs from a `dir/name`) is handled by atomicWrite.
export async function writeWikiFile(
  vault: Vault,
  page: WikiPage,
): Promise<void> {
  await atomicWrite(vault.wikiPath(page.name), page.body);
}

// Read the wiki page for `name`, or null if there is no file. The file content
// is the body verbatim; `name` is echoed back from the request (the filename is
// canonical, so two display-names that slug to the same file share storage — an
// accepted limitation, matching how Obsidian filenames can't hold those chars).
export async function readWikiByName(
  vault: Vault,
  name: string,
): Promise<WikiPage | null> {
  try {
    const body = await readFile(vault.wikiPath(name), "utf8");
    return { name, body };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
