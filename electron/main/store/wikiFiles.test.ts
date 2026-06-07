import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { WikiPage } from "../../../client/domain/types";
import { Vault } from "./vault";
import { readWikiByName, writeWikiFile } from "./wikiFiles";

async function tmpVault(): Promise<Vault> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-wikifiles-"));
  return new Vault(dir);
}

const page = (over: Partial<WikiPage> = {}): WikiPage => ({
  name: "Project Ideas",
  body: "Some notes\n\n- one\n- two",
  ...over,
});

describe("wikiFiles", () => {
  test("write → read by name is identity", async () => {
    const vault = await tmpVault();
    const p = page();
    await writeWikiFile(vault, p);
    expect(await readWikiByName(vault, p.name)).toEqual(p);
  });

  test("the file on disk is plain Markdown (no frontmatter)", async () => {
    const vault = await tmpVault();
    const p = page({ name: "Foo", body: "bar\nbaz" });
    await writeWikiFile(vault, p);
    expect(await readFile(vault.wikiPath(p.name), "utf8")).toBe("bar\nbaz");
  });

  test("a note authored with its own frontmatter is preserved verbatim", async () => {
    const vault = await tmpVault();
    // Simulates a note created/edited in Obsidian.
    const body = "---\ntags: [x]\n---\n\n# Heading\n\nbody";
    await writeWikiFile(vault, page({ name: "Obsidian Note", body }));
    expect((await readWikiByName(vault, "Obsidian Note"))?.body).toBe(body);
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
});
