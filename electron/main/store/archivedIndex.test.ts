import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { ArchivedRef } from "../../../client/store/types";
import {
  appendArchived,
  readArchivedIndex,
  removeArchived,
} from "./archivedIndex";
import { Vault } from "./vault";

async function tmpVault(): Promise<Vault> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-archived-"));
  return new Vault(dir);
}

const ref = (over: Partial<ArchivedRef> = {}): ArchivedRef => ({
  id: "id-1",
  title: "Do the hard work",
  archivedAt: "2026-06-07T20:00:00+09:00",
  path: "todo/2026/06/20260603T191242 Do the hard work.md",
  ...over,
});

describe("archivedIndex", () => {
  test("append → read round-trips a row", async () => {
    const vault = await tmpVault();
    await appendArchived(vault, ref());
    const rows = await readArchivedIndex(vault);
    expect(rows).toEqual([ref()]);
  });

  test("newest-archived first (prepend)", async () => {
    const vault = await tmpVault();
    await appendArchived(
      vault,
      ref({ id: "a", archivedAt: "2026-06-01T00:00:00Z" }),
    );
    await appendArchived(
      vault,
      ref({ id: "b", archivedAt: "2026-06-02T00:00:00Z" }),
    );
    const ids = (await readArchivedIndex(vault)).map((r) => r.id);
    expect(ids).toEqual(["b", "a"]);
  });

  test("append is idempotent on id (rewrites, never duplicates)", async () => {
    const vault = await tmpVault();
    await appendArchived(vault, ref({ id: "x", title: "First" }));
    await appendArchived(vault, ref({ id: "x", title: "Second" }));
    const rows = await readArchivedIndex(vault);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Second");
  });

  test("remove drops a row by id", async () => {
    const vault = await tmpVault();
    await appendArchived(vault, ref({ id: "a" }));
    await appendArchived(vault, ref({ id: "b" }));
    await removeArchived(vault, "a");
    const ids = (await readArchivedIndex(vault)).map((r) => r.id);
    expect(ids).toEqual(["b"]);
  });

  test("reading a missing index yields an empty list", async () => {
    const vault = await tmpVault();
    expect(await readArchivedIndex(vault)).toEqual([]);
  });

  test("a title with a bracket does not break parsing", async () => {
    const vault = await tmpVault();
    await appendArchived(vault, ref({ id: "z", title: "fix [bug]" }));
    const rows = await readArchivedIndex(vault);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("z");
  });
});
