import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { WikiPage } from "../../client/domain/types";
import { type Blobs, FsBlobs } from "./blobs";
import { Vault } from "./vault";
import {
  listWikiFiles,
  readWikiByName,
  removeWikiFile,
  renameWikiFile,
  writeWikiFile,
} from "./wikiFiles";

const exists = async (blobs: Blobs, key: string): Promise<boolean> =>
  (await blobs.stat(key)) !== null;

async function tmpVault(): Promise<{ blobs: FsBlobs; vault: Vault }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-wikifiles-"));
  return { blobs: new FsBlobs(dir), vault: new Vault() };
}

const page = (over: Partial<WikiPage> = {}): WikiPage => ({
  name: "Project Ideas",
  body: "Some notes\n\n- one\n- two",
  tags: [],
  logs: [],
  starred: false,
  ...over,
});

describe("wikiFiles", () => {
  test("write → read by name is identity", async () => {
    const { blobs, vault } = await tmpVault();
    const p = page();
    await writeWikiFile(blobs, vault, p);
    expect(await readWikiByName(blobs, vault, p.name)).toEqual(p);
  });

  test("a plain page (no tags/comments) is stored as the body verbatim", async () => {
    const { blobs, vault } = await tmpVault();
    const p = page({ name: "Foo", body: "bar\nbaz" });
    await writeWikiFile(blobs, vault, p);
    expect(await blobs.read(vault.wikiPath(p.name))).toBe("bar\nbaz");
  });

  test("tags/comments round-trip through frontmatter + a Comments section", async () => {
    const { blobs, vault } = await tmpVault();
    const p = page({
      name: "Tagged",
      body: "hello",
      tags: ["a", "b"],
      logs: [{ id: "c1", body: "hi", createdAt: "2026-06-05T10:00:00Z" }],
    });
    await writeWikiFile(blobs, vault, p);
    const onDisk = await blobs.read(vault.wikiPath(p.name));
    expect(onDisk).toContain("tags: [a, b]");
    expect(onDisk).toContain("## Comments");
    const read = await readWikiByName(blobs, vault, p.name);
    expect(read?.tags).toEqual(["a", "b"]);
    expect(read?.body).toBe("hello");
    const first = read?.logs[0];
    expect(first && "body" in first && first.body).toBe("hi");
  });

  test("a note authored with its own frontmatter is preserved verbatim", async () => {
    const { blobs, vault } = await tmpVault();
    // Simulates a note created/edited in Obsidian. With no Todaily `tags:` line,
    // the whole file (frontmatter and all) is the body, kept verbatim.
    const body = "---\naliases: [x]\n---\n\n# Heading\n\nbody";
    await writeWikiFile(blobs, vault, page({ name: "Obsidian Note", body }));
    const read = await readWikiByName(blobs, vault, "Obsidian Note");
    expect(read?.body).toBe(body);
    expect(read?.tags).toEqual([]);
  });

  test("read of a missing page is null", async () => {
    const { blobs, vault } = await tmpVault();
    expect(await readWikiByName(blobs, vault, "Nope")).toBeNull();
  });

  test("a `/` in the name nests into subdirectories (subdir/foo → wiki/subdir/foo.md)", async () => {
    const { blobs, vault } = await tmpVault();
    const p = page({ name: "subdir/foo" });
    await writeWikiFile(blobs, vault, p);
    expect(vault.wikiPath(p.name)).toBe("wiki/subdir/foo.md");
    expect(await readWikiByName(blobs, vault, p.name)).toEqual(p);
  });

  test("multi-level + sanitized segments (a/b c?/d → wiki/a/b c/d.md)", async () => {
    const { blobs, vault } = await tmpVault();
    const p = page({ name: "a/b c?/d" });
    await writeWikiFile(blobs, vault, p);
    expect(vault.wikiPath(p.name)).toBe("wiki/a/b c/d.md");
    expect(await readWikiByName(blobs, vault, p.name)).toEqual(p);
  });

  test("within-segment slug collision shares one file (filename is identity)", async () => {
    const { blobs, vault } = await tmpVault();
    // "Foo:Bar" and "Foo Bar" both slug to "Foo Bar" (the colon is sanitized);
    // with no disambiguating frontmatter they map to the same file. ("Foo/Bar"
    // would NOT collide — the slash nests into a subdirectory.)
    await writeWikiFile(
      blobs,
      vault,
      page({ name: "Foo Bar", body: "shared" }),
    );
    expect((await readWikiByName(blobs, vault, "Foo:Bar"))?.body).toBe(
      "shared",
    );
    expect((await readWikiByName(blobs, vault, "Foo Bar"))?.body).toBe(
      "shared",
    );
  });

  test("rename moves the file: old name is gone, content lives under the new", async () => {
    const { blobs, vault } = await tmpVault();
    await writeWikiFile(blobs, vault, page({ name: "Old", body: "carry" }));
    await renameWikiFile(
      blobs,
      vault,
      "Old",
      page({ name: "New", body: "carry" }),
    );
    expect(await exists(blobs, vault.wikiPath("Old"))).toBe(false);
    expect((await readWikiByName(blobs, vault, "New"))?.body).toBe("carry");
  });

  test("a display-only rename (same slug) overwrites in place, no move", async () => {
    const { blobs, vault } = await tmpVault();
    // "Foo Bar" and "Foo:Bar" slug to the same file — the rename just rewrites it.
    await writeWikiFile(
      blobs,
      vault,
      page({ name: "Foo Bar", body: "before" }),
    );
    await renameWikiFile(
      blobs,
      vault,
      "Foo Bar",
      page({ name: "Foo:Bar", body: "after" }),
    );
    expect(vault.wikiPath("Foo:Bar")).toBe(vault.wikiPath("Foo Bar"));
    expect((await readWikiByName(blobs, vault, "Foo Bar"))?.body).toBe("after");
  });

  test("rename onto an existing different page is refused (no clobber)", async () => {
    const { blobs, vault } = await tmpVault();
    await writeWikiFile(blobs, vault, page({ name: "Source", body: "src" }));
    await writeWikiFile(blobs, vault, page({ name: "Target", body: "keep" }));
    await expect(
      renameWikiFile(
        blobs,
        vault,
        "Source",
        page({ name: "Target", body: "src" }),
      ),
    ).rejects.toThrow("wiki-rename-conflict");
    // Both files survive untouched.
    expect((await readWikiByName(blobs, vault, "Source"))?.body).toBe("src");
    expect((await readWikiByName(blobs, vault, "Target"))?.body).toBe("keep");
  });

  test("remove deletes the file; a missing page is a no-op", async () => {
    const { blobs, vault } = await tmpVault();
    await writeWikiFile(blobs, vault, page({ name: "Doomed" }));
    await removeWikiFile(blobs, vault, "Doomed");
    expect(await readWikiByName(blobs, vault, "Doomed")).toBeNull();
    await expect(
      removeWikiFile(blobs, vault, "Never"),
    ).resolves.toBeUndefined();
  });

  test("listWikiFiles is empty when the wiki directory is absent", async () => {
    const { blobs, vault } = await tmpVault();
    expect(await listWikiFiles(blobs, vault)).toEqual([]);
  });

  test("listWikiFiles lists every page; nested names round-trip to their file", async () => {
    const { blobs, vault } = await tmpVault();
    await writeWikiFile(blobs, vault, page({ name: "Alpha" }));
    await writeWikiFile(blobs, vault, page({ name: "subdir/Beta" }));
    const refs = await listWikiFiles(blobs, vault);
    expect(refs.map((r) => r.name).sort()).toEqual(["Alpha", "subdir/Beta"]);
    // Each listed name resolves back to the file it was scanned from, and the
    // mtime is surfaced as an ISO `updatedAt`.
    for (const r of refs) {
      expect(await exists(blobs, vault.wikiPath(r.name))).toBe(true);
      expect(() => new Date(r.updatedAt).toISOString()).not.toThrow();
    }
  });

  test("listWikiFiles surfaces each page's starred flag (read from frontmatter)", async () => {
    const { blobs, vault } = await tmpVault();
    await writeWikiFile(blobs, vault, page({ name: "Pinned", starred: true }));
    await writeWikiFile(blobs, vault, page({ name: "Plain", starred: false }));
    const byName = new Map(
      (await listWikiFiles(blobs, vault)).map((r) => [r.name, r.starred]),
    );
    expect(byName.get("Pinned")).toBe(true);
    expect(byName.get("Plain")).toBe(false);
  });
});
