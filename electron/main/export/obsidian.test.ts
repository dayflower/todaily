import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Item } from "../../../client/domain/types";
import { exportItems } from "./obsidian";

async function tmpDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "todaily-export-"));
}

const item = (over: Partial<Item> = {}): Item => ({
  id: "a",
  title: "T",
  detail: "",
  wiki: "",
  comments: [],
  status: "inbox",
  horizon: "today",
  archivedAt: null,
  starred: false,
  size: null,
  tags: [],
  parentId: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

describe("exportItems", () => {
  test("writes one Markdown note per item plus a JSON dump", async () => {
    const dir = await tmpDir();
    const summary = await exportItems(
      [item({ id: "a", title: "First" }), item({ id: "b", title: "Second" })],
      dir,
    );

    expect(summary.itemCount).toBe(2);
    // two notes + the combined JSON
    expect(summary.fileCount).toBe(3);

    const files = (await readdir(dir)).sort();
    expect(files).toEqual(["First.md", "Second.md", "todaily-export.json"]);

    const json = JSON.parse(
      await readFile(join(dir, "todaily-export.json"), "utf8"),
    ) as Item[];
    expect(json.map((i) => i.id)).toEqual(["a", "b"]);
  });

  test("disambiguates duplicate titles instead of overwriting", async () => {
    const dir = await tmpDir();
    const summary = await exportItems(
      [item({ id: "a", title: "Dup" }), item({ id: "b", title: "Dup" })],
      dir,
    );

    expect(summary.fileCount).toBe(3);
    const files = (await readdir(dir)).sort();
    expect(files).toEqual(["Dup 2.md", "Dup.md", "todaily-export.json"]);
  });

  test("renders frontmatter and body sections", async () => {
    const dir = await tmpDir();
    await exportItems(
      [
        item({
          id: "a",
          title: "Note",
          status: "focus",
          tags: ["x", "y"],
          detail: "do the thing",
          comments: [
            { id: "c", body: "hi", createdAt: "2026-01-02T00:00:00Z" },
          ],
        }),
      ],
      dir,
    );

    const md = await readFile(join(dir, "Note.md"), "utf8");
    expect(md).toContain("status: focus");
    expect(md).toContain("tags: [x, y]");
    expect(md).toContain("# Note");
    expect(md).toContain("do the thing");
    expect(md).toContain("## Comments");
    expect(md).toContain("hi");
  });

  test("falls back to the id when the title is empty", async () => {
    const dir = await tmpDir();
    await exportItems([item({ id: "abc", title: "   " })], dir);
    const files = await readdir(dir);
    expect(files).toContain("abc.md");
  });
});
