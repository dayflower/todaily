import { access, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { WikiPage } from "../../../client/domain/types";
import { Vault } from "./vault";
import {
  listWikiFiles,
  readWikiByName,
  removeWikiFile,
  renameWikiFile,
  writeWikiFile,
} from "./wikiFiles";

const exists = (p: string): Promise<boolean> =>
  access(p).then(
    () => true,
    () => false,
  );

async function tmpVault(): Promise<Vault> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-wikifiles-"));
  return new Vault(dir);
}

const page = (over: Partial<WikiPage> = {}): WikiPage => ({
  name: "Project Ideas",
  body: "Some notes\n\n- one\n- two",
  tags: [],
  logs: [],
  ...over,
});

describe("wikiFiles", () => {
  test("write → read by name is identity", async () => {
    const vault = await tmpVault();
    const p = page();
    await writeWikiFile(vault, p);
    expect(await readWikiByName(vault, p.name)).toEqual(p);
  });

  test("a plain page (no tags/comments) is stored as the body verbatim", async () => {
    const vault = await tmpVault();
    const p = page({ name: "Foo", body: "bar\nbaz" });
    await writeWikiFile(vault, p);
    expect(await readFile(vault.wikiPath(p.name), "utf8")).toBe("bar\nbaz");
  });

  test("tags/comments round-trip through frontmatter + a Comments section", async () => {
    const vault = await tmpVault();
    const p = page({
      name: "Tagged",
      body: "hello",
      tags: ["a", "b"],
      logs: [{ id: "c1", body: "hi", createdAt: "2026-06-05T10:00:00Z" }],
    });
    await writeWikiFile(vault, p);
    const onDisk = await readFile(vault.wikiPath(p.name), "utf8");
    expect(onDisk).toContain("tags: [a, b]");
    expect(onDisk).toContain("## Comments");
    const read = await readWikiByName(vault, p.name);
    expect(read?.tags).toEqual(["a", "b"]);
    expect(read?.body).toBe("hello");
    const first = read?.logs[0];
    expect(first && "body" in first && first.body).toBe("hi");
  });

  test("a note authored with its own frontmatter is preserved verbatim", async () => {
    const vault = await tmpVault();
    // Simulates a note created/edited in Obsidian. With no Todaily `tags:` line,
    // the whole file (frontmatter and all) is the body, kept verbatim.
    const body = "---\naliases: [x]\n---\n\n# Heading\n\nbody";
    await writeWikiFile(vault, page({ name: "Obsidian Note", body }));
    const read = await readWikiByName(vault, "Obsidian Note");
    expect(read?.body).toBe(body);
    expect(read?.tags).toEqual([]);
  });

  test("read of a missing page is null", async () => {
    const vault = await tmpVault();
    expect(await readWikiByName(vault, "Nope")).toBeNull();
  });

  test("a `/` in the name nests into subdirectories (subdir/foo → wiki/subdir/foo.md)", async () => {
    const vault = await tmpVault();
    const p = page({ name: "subdir/foo" });
    await writeWikiFile(vault, p);
    expect(vault.wikiPath(p.name)).toBe(
      join(vault.root, "wiki", "subdir", "foo.md"),
    );
    expect(await readWikiByName(vault, p.name)).toEqual(p);
  });

  test("multi-level + sanitized segments (a/b c?/d → wiki/a/b c/d.md)", async () => {
    const vault = await tmpVault();
    const p = page({ name: "a/b c?/d" });
    await writeWikiFile(vault, p);
    expect(vault.wikiPath(p.name)).toBe(
      join(vault.root, "wiki", "a", "b c", "d.md"),
    );
    expect(await readWikiByName(vault, p.name)).toEqual(p);
  });

  test("within-segment slug collision shares one file (filename is identity)", async () => {
    const vault = await tmpVault();
    // "Foo:Bar" and "Foo Bar" both slug to "Foo Bar" (the colon is sanitized);
    // with no disambiguating frontmatter they map to the same file. ("Foo/Bar"
    // would NOT collide — the slash nests into a subdirectory.)
    await writeWikiFile(vault, page({ name: "Foo Bar", body: "shared" }));
    expect((await readWikiByName(vault, "Foo:Bar"))?.body).toBe("shared");
    expect((await readWikiByName(vault, "Foo Bar"))?.body).toBe("shared");
  });

  test("rename moves the file: old name is gone, content lives under the new", async () => {
    const vault = await tmpVault();
    await writeWikiFile(vault, page({ name: "Old", body: "carry" }));
    await renameWikiFile(vault, "Old", page({ name: "New", body: "carry" }));
    expect(await exists(vault.wikiPath("Old"))).toBe(false);
    expect((await readWikiByName(vault, "New"))?.body).toBe("carry");
  });

  test("a display-only rename (same slug) overwrites in place, no move", async () => {
    const vault = await tmpVault();
    // "Foo Bar" and "Foo:Bar" slug to the same file — the rename just rewrites it.
    await writeWikiFile(vault, page({ name: "Foo Bar", body: "before" }));
    await renameWikiFile(
      vault,
      "Foo Bar",
      page({ name: "Foo:Bar", body: "after" }),
    );
    expect(vault.wikiPath("Foo:Bar")).toBe(vault.wikiPath("Foo Bar"));
    expect((await readWikiByName(vault, "Foo Bar"))?.body).toBe("after");
  });

  test("rename onto an existing different page is refused (no clobber)", async () => {
    const vault = await tmpVault();
    await writeWikiFile(vault, page({ name: "Source", body: "src" }));
    await writeWikiFile(vault, page({ name: "Target", body: "keep" }));
    await expect(
      renameWikiFile(vault, "Source", page({ name: "Target", body: "src" })),
    ).rejects.toThrow("wiki-rename-conflict");
    // Both files survive untouched.
    expect((await readWikiByName(vault, "Source"))?.body).toBe("src");
    expect((await readWikiByName(vault, "Target"))?.body).toBe("keep");
  });

  test("remove deletes the file; a missing page is a no-op", async () => {
    const vault = await tmpVault();
    await writeWikiFile(vault, page({ name: "Doomed" }));
    await removeWikiFile(vault, "Doomed");
    expect(await readWikiByName(vault, "Doomed")).toBeNull();
    await expect(removeWikiFile(vault, "Never")).resolves.toBeUndefined();
  });

  test("listWikiFiles is empty when the wiki directory is absent", async () => {
    const vault = await tmpVault();
    expect(await listWikiFiles(vault)).toEqual([]);
  });

  test("listWikiFiles lists every page; nested names round-trip to their file", async () => {
    const vault = await tmpVault();
    await writeWikiFile(vault, page({ name: "Alpha" }));
    await writeWikiFile(vault, page({ name: "subdir/Beta" }));
    const refs = await listWikiFiles(vault);
    expect(refs.map((r) => r.name).sort()).toEqual(["Alpha", "subdir/Beta"]);
    // Each listed name resolves back to the file it was scanned from, and the
    // mtime is surfaced as an ISO `updatedAt`.
    for (const r of refs) {
      expect(await exists(vault.wikiPath(r.name))).toBe(true);
      expect(() => new Date(r.updatedAt).toISOString()).not.toThrow();
    }
  });
});
