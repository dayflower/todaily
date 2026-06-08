import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Item } from "../../../client/domain/types";
import { readArchivedIndex } from "./archivedIndex";
import { FileStore } from "./fileStore";
import { TodoService } from "./service";
import { Vault } from "./vault";

const item = (over: Partial<Item> = {}): Item => ({
  id: "x",
  title: "T",
  description: "",
  notes: "",
  comments: [],
  status: "inbox",
  horizon: "today",
  archivedAt: null,
  waitingSince: null,
  starred: false,
  size: null,
  tags: [],
  parentId: null,
  createdAt: new Date(2026, 0, 1, 8, 0, 0).toISOString(),
  updatedAt: new Date(2026, 0, 1, 8, 0, 0).toISOString(),
  ...over,
});

async function setup(items: Item[]): Promise<{
  path: string;
  vault: Vault;
}> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-migration-"));
  const path = join(dir, "data.json");
  // A schema-2 file with archived items still inline (the pre-migration shape).
  await writeFile(
    path,
    JSON.stringify({ schema: 2, items, events: [], logs: [] }),
  );
  return { path, vault: new Vault(join(dir, "vault")) };
}

describe("schema 2 → 3 archived-out migration", () => {
  test("relocates archived items to the file tree and drops them from JSON", async () => {
    const archived = item({
      id: "arch-1",
      title: "Old done thing",
      horizon: "archived",
      archivedAt: new Date(2026, 0, 2, 9, 0, 0).toISOString(),
    });
    const active = item({ id: "act-1", title: "Still active" });
    const { path, vault } = await setup([archived, active]);

    const service = await TodoService.open(new FileStore(path, 1), vault);

    // Active item stays in JSON; archived item is gone from the working set.
    const items = await service.list();
    expect(items.map((i) => i.id)).toEqual(["act-1"]);

    // An index row + a per-item file exist for the archived item.
    const refs = await readArchivedIndex(vault);
    expect(refs.map((r) => r.id)).toEqual(["arch-1"]);
    const fileContent = await readFile(vault.resolve(refs[0].path), "utf8");
    expect(fileContent).toContain("title: Old done thing");
    expect(fileContent).toContain("horizon: archived");
  });

  test("re-opening the migrated file is a no-op (idempotent)", async () => {
    const archived = item({ id: "a", horizon: "archived" });
    const { path, vault } = await setup([archived, item({ id: "b" })]);

    const first = await TodoService.open(new FileStore(path, 1), vault);
    await first.flush();

    // The persisted file is now at the current schema with only the active item
    // (the archived-out relocation bumps straight to CURRENT_SCHEMA, past the
    // additive meetings + unified-log upgrades).
    const persisted = JSON.parse(await readFile(path, "utf8"));
    expect(persisted.schema).toBe(8);
    expect(persisted.items.map((i: Item) => i.id)).toEqual(["b"]);

    // Re-open: still one active item, still exactly one archived index row.
    const second = await TodoService.open(new FileStore(path, 1), vault);
    expect((await second.list()).map((i) => i.id)).toEqual(["b"]);
    expect((await readArchivedIndex(vault)).map((r) => r.id)).toEqual(["a"]);
  });

  test("a fresh (current-schema) store needs no migration", async () => {
    const dir = await mkdtemp(join(tmpdir(), "todaily-migration-fresh-"));
    const path = join(dir, "data.json");
    const vault = new Vault(join(dir, "vault"));
    const service = await TodoService.open(new FileStore(path, 1), vault);
    await service.create(item({ title: "New" }));
    await service.flush();
    const persisted = JSON.parse(await readFile(path, "utf8"));
    expect(persisted.schema).toBe(8);
    expect(await readArchivedIndex(vault)).toEqual([]);
  });
});
