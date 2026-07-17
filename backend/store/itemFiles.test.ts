import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { TodoItem } from "../../client/domain/types";
import { FsBlobs } from "./blobs";
import {
  findItemFileById,
  readItemFileByPath,
  readItemFileByRef,
  writeItemFile,
} from "./itemFiles";
import { Vault } from "./vault";

async function tmpVault(): Promise<{ blobs: FsBlobs; vault: Vault }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-itemfiles-"));
  return { blobs: new FsBlobs(dir), vault: new Vault() };
}

const item = (over: Partial<TodoItem> = {}): TodoItem => ({
  id: "item-1",
  title: "Do the hard work",
  description: "detail body",
  notes: "",
  logs: [],
  status: "doing",
  horizon: "today",
  archivedAt: null,
  waitingSince: null,
  completedAt: null,
  droppedAt: null,
  starred: false,
  urgent: false,
  important: false,
  size: "M",
  due: null,
  tags: ["work"],
  parentId: null,
  // Local-time instant so the path day matches regardless of host TZ.
  createdAt: new Date(2026, 5, 3, 19, 12, 42).toISOString(),
  updatedAt: new Date(2026, 5, 7, 11, 38, 42).toISOString(),
  ...over,
});

describe("itemFiles", () => {
  test("write → read by path is identity (modulo comment ids)", async () => {
    const { blobs, vault } = await tmpVault();
    const it = item();
    await writeItemFile(blobs, vault, it);
    const read = await readItemFileByPath(blobs, vault.itemPath(it));
    expect(read).toEqual(it);
  });

  test("a title rename removes the old slug file", async () => {
    const { blobs, vault } = await tmpVault();
    const it = item({ title: "Old title" });
    await writeItemFile(blobs, vault, it);
    const renamed = { ...it, title: "New title" };
    await writeItemFile(blobs, vault, renamed);
    // Only the renamed file resolves; the id is still findable.
    const found = await findItemFileById(blobs, vault, it.id);
    expect(found).toBe(vault.itemPath(renamed));
    const read = await readItemFileByPath(blobs, vault.itemPath(renamed));
    expect(read?.title).toBe("New title");
  });

  test("findItemFileById returns null when absent", async () => {
    const { blobs, vault } = await tmpVault();
    expect(await findItemFileById(blobs, vault, "ghost")).toBeNull();
  });

  test("readItemFileByPath returns null for a missing file", async () => {
    const { blobs } = await tmpVault();
    expect(await readItemFileByPath(blobs, "todo/nope.md")).toBeNull();
  });

  test("readItemFileByRef falls back to the id scan on a stale path", async () => {
    const { blobs, vault } = await tmpVault();
    const it = item();
    await writeItemFile(blobs, vault, it);
    // A ref whose path predates a layout change: the file lives elsewhere now,
    // but the frontmatter id still resolves it (SPEC#persistence).
    const stale = { id: it.id, path: "todo/20260603 Do the hard work.md" };
    expect(await readItemFileByRef(blobs, vault, stale)).toEqual(it);
  });

  test("readItemFileByRef returns null when the file is gone entirely", async () => {
    const { blobs, vault } = await tmpVault();
    const ref = { id: "ghost", path: "todo/nope.md" };
    expect(await readItemFileByRef(blobs, vault, ref)).toBeNull();
  });
});
