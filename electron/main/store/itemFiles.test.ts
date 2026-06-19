import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { TaskItem } from "../../../client/domain/types";
import {
  findItemFileById,
  readItemFileByPath,
  writeItemFile,
} from "./itemFiles";
import { Vault } from "./vault";

async function tmpVault(): Promise<Vault> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-itemfiles-"));
  return new Vault(dir);
}

const item = (over: Partial<TaskItem> = {}): TaskItem => ({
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
    const vault = await tmpVault();
    const it = item();
    await writeItemFile(vault, it);
    const rel = vault.relative(vault.itemPath(it));
    const read = await readItemFileByPath(vault, rel);
    expect(read).toEqual(it);
  });

  test("a title rename removes the old slug file", async () => {
    const vault = await tmpVault();
    const it = item({ title: "Old title" });
    await writeItemFile(vault, it);
    const renamed = { ...it, title: "New title" };
    await writeItemFile(vault, renamed);
    // Only the renamed file resolves; the id is still findable.
    const found = await findItemFileById(vault, it.id);
    expect(found).toBe(vault.itemPath(renamed));
    const read = await readItemFileByPath(
      vault,
      vault.relative(vault.itemPath(renamed)),
    );
    expect(read?.title).toBe("New title");
  });

  test("findItemFileById returns null when absent", async () => {
    const vault = await tmpVault();
    expect(await findItemFileById(vault, "ghost")).toBeNull();
  });

  test("readItemFileByPath returns null for a missing file", async () => {
    const vault = await tmpVault();
    expect(await readItemFileByPath(vault, "todo/nope.md")).toBeNull();
  });
});
