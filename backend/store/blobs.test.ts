// `Blobs` contract test.
//
// One shared suite run against every backend, proving the abstraction is
// genuinely swappable — the same store logic works on whichever `Blobs` it is
// handed. `FsBlobs` (a tmp dir), `MemoryBlobs`, and `ObjectStoreBlobs` over an
// in-memory `ObjectStore` (the object-store adapter, exercised without a network)
// are all run against the identical contract.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { type Blobs, FsBlobs, MemoryBlobs } from "./blobs";
import { MemoryObjectStore } from "./objectStore";
import { ObjectStoreBlobs } from "./objectStoreBlobs";

function runBlobsContract(name: string, make: () => Promise<Blobs>): void {
  describe(`Blobs contract: ${name}`, () => {
    test("read of an absent key is null", async () => {
      const blobs = await make();
      expect(await blobs.read("nope.md")).toBeNull();
    });

    test("write → read round-trips identically", async () => {
      const blobs = await make();
      await blobs.write("a/b.md", "hello\nworld");
      expect(await blobs.read("a/b.md")).toBe("hello\nworld");
    });

    test("write overwrites in place", async () => {
      const blobs = await make();
      await blobs.write("x.md", "one");
      await blobs.write("x.md", "two");
      expect(await blobs.read("x.md")).toBe("two");
    });

    test("remove deletes; removing an absent key is a no-op", async () => {
      const blobs = await make();
      await blobs.write("gone.md", "bye");
      await blobs.remove("gone.md");
      expect(await blobs.read("gone.md")).toBeNull();
      await expect(blobs.remove("never.md")).resolves.toBeUndefined();
    });

    test("stat is null when absent, present with an mtime after a write", async () => {
      const blobs = await make();
      expect(await blobs.stat("s.md")).toBeNull();
      await blobs.write("s.md", "data");
      const s = await blobs.stat("s.md");
      expect(s).not.toBeNull();
      expect(s?.mtime).toBeInstanceOf(Date);
    });

    test("list returns files under the prefix only, with metadata", async () => {
      const blobs = await make();
      await blobs.write("wiki/one.md", "1");
      await blobs.write("wiki/sub/two.md", "2");
      await blobs.write("todo/elsewhere.md", "x");
      const keys = (await blobs.list("wiki/")).map((e) => e.key).sort();
      expect(keys).toEqual(["wiki/one.md", "wiki/sub/two.md"]);
      const entry = (await blobs.list("wiki/")).find(
        (e) => e.key === "wiki/one.md",
      );
      expect(entry?.mtime).toBeInstanceOf(Date);
    });

    test("list of an absent prefix is empty", async () => {
      const blobs = await make();
      expect(await blobs.list("ghost/")).toEqual([]);
    });

    test("a later write reports an mtime ≥ an earlier one", async () => {
      const blobs = await make();
      await blobs.write("t.md", "first");
      const a = await blobs.stat("t.md");
      await blobs.write("t.md", "second");
      const b = await blobs.stat("t.md");
      expect(b?.mtime.getTime()).toBeGreaterThanOrEqual(
        a?.mtime.getTime() ?? 0,
      );
    });
  });
}

runBlobsContract("FsBlobs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "todaily-blobs-"));
  return new FsBlobs(dir);
});

runBlobsContract("MemoryBlobs", async () => new MemoryBlobs());

// `FsBlobs` is the single traversal sink: a key whose resolved path escapes the
// vault root must be refused on every operation, so a `..` that slips through a
// caller (e.g. a wiki page name or a hostile `archived.md` path) can't reach the
// filesystem.
describe("FsBlobs traversal containment", () => {
  const make = async () => {
    const dir = await mkdtemp(join(tmpdir(), "todaily-blobs-esc-"));
    return new FsBlobs(dir);
  };

  test("read/write/remove/stat reject a key that escapes the root", async () => {
    const blobs = await make();
    const escaping = "../escaped.md";
    await expect(blobs.read(escaping)).rejects.toThrow(/escapes vault root/);
    await expect(blobs.write(escaping, "x")).rejects.toThrow(
      /escapes vault root/,
    );
    await expect(blobs.remove(escaping)).rejects.toThrow(/escapes vault root/);
    await expect(blobs.stat(escaping)).rejects.toThrow(/escapes vault root/);
  });

  test("an embedded `..` that still resolves outside is rejected", async () => {
    const blobs = await make();
    await expect(blobs.read("wiki/../../secret.md")).rejects.toThrow(
      /escapes vault root/,
    );
  });

  test("a `..` that stays inside the root is allowed", async () => {
    const blobs = await make();
    await blobs.write("wiki/sub/../ok.md", "fine");
    expect(await blobs.read("wiki/ok.md")).toBe("fine");
  });
});

// The object-store adapter: vault keys → object keys over a (here in-memory) store.
// A non-empty prefix is used so the key mapping is genuinely exercised.
runBlobsContract(
  "ObjectStoreBlobs over MemoryObjectStore",
  async () => new ObjectStoreBlobs(new MemoryObjectStore(), "vault/"),
);
