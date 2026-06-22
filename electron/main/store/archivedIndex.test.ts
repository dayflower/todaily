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
import { FsBlobs } from "./blobs";
import { Vault } from "./vault";

async function tmpVault(): Promise<{ blobs: FsBlobs; vault: Vault }> {
  const dir = await mkdtemp(join(tmpdir(), "todaily-archived-"));
  return { blobs: new FsBlobs(dir), vault: new Vault() };
}

const ref = (over: Partial<ArchivedRef> = {}): ArchivedRef => ({
  id: "id-1",
  title: "Do the hard work",
  archivedAt: "2026-06-07T20:00:00+09:00",
  path: "todo/202606/20260603T191242 Do the hard work.md",
  ...over,
});

describe("archivedIndex", () => {
  test("append → read round-trips a row", async () => {
    const { blobs, vault } = await tmpVault();
    await appendArchived(blobs, vault, ref());
    const rows = await readArchivedIndex(blobs, vault);
    expect(rows).toEqual([ref()]);
  });

  test("newest-archived first (prepend)", async () => {
    const { blobs, vault } = await tmpVault();
    await appendArchived(
      blobs,
      vault,
      ref({ id: "a", archivedAt: "2026-06-01T00:00:00Z" }),
    );
    await appendArchived(
      blobs,
      vault,
      ref({ id: "b", archivedAt: "2026-06-02T00:00:00Z" }),
    );
    const ids = (await readArchivedIndex(blobs, vault)).map((r) => r.id);
    expect(ids).toEqual(["b", "a"]);
  });

  test("append is idempotent on id (rewrites, never duplicates)", async () => {
    const { blobs, vault } = await tmpVault();
    await appendArchived(blobs, vault, ref({ id: "x", title: "First" }));
    await appendArchived(blobs, vault, ref({ id: "x", title: "Second" }));
    const rows = await readArchivedIndex(blobs, vault);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Second");
  });

  test("remove drops a row by id", async () => {
    const { blobs, vault } = await tmpVault();
    await appendArchived(blobs, vault, ref({ id: "a" }));
    await appendArchived(blobs, vault, ref({ id: "b" }));
    await removeArchived(blobs, vault, "a");
    const ids = (await readArchivedIndex(blobs, vault)).map((r) => r.id);
    expect(ids).toEqual(["b"]);
  });

  test("reading a missing index yields an empty list", async () => {
    const { blobs, vault } = await tmpVault();
    expect(await readArchivedIndex(blobs, vault)).toEqual([]);
  });

  test("a title with a bracket does not break parsing", async () => {
    const { blobs, vault } = await tmpVault();
    await appendArchived(blobs, vault, ref({ id: "z", title: "fix [bug]" }));
    const rows = await readArchivedIndex(blobs, vault);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("z");
  });
});
