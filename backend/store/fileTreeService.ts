// The vault file-tree side of the store (Phase 4 #6): the read paths into the
// Markdown tree (archived items, daily-log existence, Wiki pages + their tag
// scans) and the Wiki page writes. Constructed only when a vault is configured,
// so every method here can assume a non-null `vault` — the null-vault fallbacks
// (return empty / null / throw) live in the TodoService facade.
//
// The day's working set is NOT here — it lives in ItemService. These methods
// touch only files (plus, for Wiki, they report back whether a write was a real
// create / delete so the facade can log the matching milestone via ItemService).

import type { TodoItem, WikiPage } from "../../client/domain/types";
import { clone } from "../../client/domain/util";
import type { ArchivedRef, WikiRef } from "../../client/store/types";
import { readArchivedIndex } from "./archivedIndex";
import type { Blobs } from "./blobs";
import { readItemFileByRef } from "./itemFiles";
import type { Vault } from "./vault";
import {
  collectWikiTags,
  listWikiFiles,
  readWikiByName,
  removeWikiFile,
  renameWikiFile,
  searchWikiFilesByTag,
  writeWikiFile,
} from "./wikiFiles";

export class FileTreeService {
  constructor(
    private readonly blobs: Blobs,
    private readonly vault: Vault,
  ) {}

  // --- Archived items, sourced from the file tree ------------------------

  // The `archived.md` index rows (newest-archived first, as stored).
  async archivedRefs(): Promise<ArchivedRef[]> {
    return readArchivedIndex(this.blobs, this.vault);
  }

  // Read one full archived item from its per-item file (read-only DetailPage).
  // `readItemFileByRef` falls back to the frontmatter-id scan when the indexed
  // path went stale (SPEC#persistence).
  async getArchived(id: string): Promise<TodoItem | null> {
    const ref = (await readArchivedIndex(this.blobs, this.vault)).find(
      (r) => r.id === id,
    );
    if (!ref) return null;
    return readItemFileByRef(this.blobs, this.vault, ref);
  }

  // Whether a daily-log file already exists for the current calendar day — so
  // `Start day` can warn before a new session would overwrite it at the next EOD
  // (SPEC#model). Uses `new Date()` (the picker's "today"), not the session day.
  async dailyLogExists(): Promise<boolean> {
    return (await this.blobs.stat(this.vault.dailyPath(new Date()))) !== null;
  }

  // --- Standalone Wiki pages, backed by the file tree (SPEC#wiki) -----------
  //
  // Wiki pages live ONLY as `wiki/<slug>.md` files (the filename is the identity)
  // — never in `data.json` — so they need no schema change and are not day-scoped
  // or archived. The file's body/tags/comments are encoded by wikiMarkdown.ts
  // (see wikiFiles.ts).

  // Attach a wiki page's filesystem-derived timestamps. A wiki file carries no
  // Todaily frontmatter, so its timestamps come from the file's stat: mtime is
  // the last edit, birthtime the creation. birthtime is unreliable on some
  // filesystems (reported as 0 / epoch, or after mtime), so fall back to mtime
  // and never report a creation later than the last edit. Returns the page
  // unchanged if the stat fails (e.g. the file was removed mid-flight).
  private async withWikiTimestamps(
    name: string,
    page: WikiPage,
  ): Promise<WikiPage> {
    const s = await this.blobs.stat(this.vault.wikiPath(name));
    if (s === null) return page; // removed mid-flight
    const updatedAt = s.mtime.toISOString();
    // `birthtime` is null on backends without a creation time (S3, the in-memory
    // double); fall back to mtime so createdAt is never later than the last edit.
    const createdAt = s.birthtime ? s.birthtime.toISOString() : updatedAt;
    return { ...page, createdAt, updatedAt };
  }

  async getWiki(name: string): Promise<WikiPage | null> {
    const page = await readWikiByName(this.blobs, this.vault, name);
    if (!page) return null;
    return this.withWikiTimestamps(name, page);
  }

  // Write (or overwrite) a page's file, reporting whether the file already
  // existed (so the facade logs `wiki.created` exactly once) and echoing the
  // saved page back with fresh stat timestamps (the write just bumped mtime).
  // The existence check is a cheap `stat`; the write follows regardless.
  async writeWiki(
    page: WikiPage,
  ): Promise<{ existed: boolean; saved: WikiPage }> {
    const existed =
      (await this.blobs.stat(this.vault.wikiPath(page.name))) !== null;
    await writeWikiFile(this.blobs, this.vault, page);
    const saved = await this.withWikiTimestamps(page.name, clone(page));
    return { existed, saved };
  }

  // List every wiki page (the Wiki index, SPEC#wiki): a cheap scan of
  // `wiki/**/*.md` (names + mtime only, no body read).
  async listWiki(): Promise<WikiRef[]> {
    return listWikiFiles(this.blobs, this.vault);
  }

  // Wiki hits for the cross-cutting tag search (SPEC#tags): the pages whose
  // `tags:` frontmatter includes `tag` (case-insensitive), as `WikiRef`s.
  async searchWikiByTag(tag: string): Promise<WikiRef[]> {
    return searchWikiFilesByTag(this.blobs, this.vault, tag);
  }

  // Every wiki page's tag list, for the Tags index aggregation (SPEC#tags).
  async collectWikiTags(): Promise<string[][]> {
    return collectWikiTags(this.blobs, this.vault);
  }

  // Rename a page: move its file to the slug of `page.name` and write `page`
  // there. Rejects with `wiki-rename-conflict` if a different page already
  // occupies the target (no clobber). Wikilink references elsewhere are left
  // unchanged (dangling, Obsidian-style) — there is no vault-wide rewrite.
  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    await renameWikiFile(this.blobs, this.vault, from, page);
    return clone(page);
  }

  // Delete a page's file, reporting whether a file actually existed — a
  // never-saved page deletes silently (matching removeWikiFile's no-op), and the
  // facade logs `wiki.deleted` only when something was really removed.
  async deleteWiki(name: string): Promise<boolean> {
    const existed = (await this.blobs.stat(this.vault.wikiPath(name))) !== null;
    await removeWikiFile(this.blobs, this.vault, name);
    return existed;
  }
}
