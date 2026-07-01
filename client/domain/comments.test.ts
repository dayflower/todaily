import { describe, expect, it } from "vitest";
import {
  makeCommentOps,
  withCommentEdited,
  withCommentImportant,
  withReplyAppended,
  withReplyEdited,
  withReplyImportant,
  withReplyRemoved,
} from "./comments";
import type { CommentEntry, EntryLog, ItemSystemEntry } from "./types";

function comment(id: string, replies?: CommentEntry[]): CommentEntry {
  return {
    id,
    body: id,
    createdAt: `${id}-created`,
    ...(replies ? { replies } : {}),
  };
}

describe("withCommentEdited", () => {
  it("replaces the body and stamps editedAt on the matching comment only", () => {
    const comments = [comment("a"), comment("b")];
    const next = withCommentEdited(
      comments,
      "a",
      "new",
      "2026-06-14T00:00:00Z",
    );
    expect(next[0]).toEqual({
      id: "a",
      body: "new",
      createdAt: "a-created",
      editedAt: "2026-06-14T00:00:00Z",
    });
    expect(next[1]).toBe(comments[1]); // untouched comment keeps its identity
  });

  it("is a no-op for an unknown id", () => {
    const comments = [comment("a")];
    expect(withCommentEdited(comments, "x", "new", "t")).toEqual(comments);
  });
});

describe("withReplyAppended", () => {
  it("appends a reply, creating the array when the comment has none", () => {
    const comments = [comment("a")];
    const reply = comment("r1");
    const next = withReplyAppended(comments, "a", reply);
    expect((next[0] as CommentEntry).replies).toEqual([reply]);
  });

  it("appends to an existing thread", () => {
    const comments = [comment("a", [comment("r1")])];
    const next = withReplyAppended(comments, "a", comment("r2"));
    expect((next[0] as CommentEntry).replies?.map((r) => r.id)).toEqual([
      "r1",
      "r2",
    ]);
  });
});

describe("withReplyEdited", () => {
  it("replaces the matching reply's body and stamps editedAt", () => {
    const comments = [comment("a", [comment("r1"), comment("r2")])];
    const next = withReplyEdited(comments, "a", "r2", "new", "t");
    expect((next[0] as CommentEntry).replies?.[1]).toEqual({
      id: "r2",
      body: "new",
      createdAt: "r2-created",
      editedAt: "t",
    });
    expect((next[0] as CommentEntry).replies?.[0].body).toBe("r1"); // sibling untouched
  });
});

describe("withCommentImportant", () => {
  it("sets the favorite mark on the matching comment only", () => {
    const comments = [comment("a"), comment("b")];
    const next = withCommentImportant(comments, "a", true);
    expect(next[0]).toEqual({
      id: "a",
      body: "a",
      createdAt: "a-created",
      important: true,
    });
    expect(next[1]).toBe(comments[1]); // sibling untouched
  });

  it("clears the mark when passed false", () => {
    const comments = [{ ...comment("a"), important: true }];
    expect(withCommentImportant(comments, "a", false)[0]).toMatchObject({
      important: false,
    });
  });

  it("is a no-op for an unknown id", () => {
    const comments = [comment("a")];
    expect(withCommentImportant(comments, "x", true)).toEqual(comments);
  });
});

describe("withReplyImportant", () => {
  it("sets the mark on the matching reply only", () => {
    const comments = [comment("a", [comment("r1"), comment("r2")])];
    const next = withReplyImportant(comments, "a", "r2", true);
    expect((next[0] as CommentEntry).replies?.[1]).toEqual({
      id: "r2",
      body: "r2",
      createdAt: "r2-created",
      important: true,
    });
    expect((next[0] as CommentEntry).replies?.[0]).not.toHaveProperty(
      "important",
    );
  });
});

describe("withReplyRemoved", () => {
  it("drops the matching reply from the thread", () => {
    const comments = [comment("a", [comment("r1"), comment("r2")])];
    const next = withReplyRemoved(comments, "a", "r1");
    expect((next[0] as CommentEntry).replies?.map((r) => r.id)).toEqual(["r2"]);
  });

  it("is a no-op for a comment with no replies", () => {
    const comments = [comment("a")];
    expect(
      (withReplyRemoved(comments, "a", "r1")[0] as CommentEntry).replies,
    ).toEqual([]);
  });
});

describe("makeCommentOps", () => {
  // A host that holds a mutable comments array; `apply` swaps it in (mirroring an
  // item/dailyTask/wiki optimistic write). Injected `newId`/`now` are fixed so the
  // minted ids + timestamps are deterministic.
  function host(initial: EntryLog[] = []) {
    const state = { logs: initial };
    const ops = makeCommentOps({
      getLogs: () => state.logs,
      apply: (logs) => {
        state.logs = logs;
      },
      newId: () => "new-id",
      now: () => "now-stamp",
    });
    return { state, ops };
  }

  const sys = (id: string): ItemSystemEntry => ({
    kind: "system",
    id,
    createdAt: `${id}-created`,
    message: id,
  });

  it("onAddComment appends a freshly minted comment", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddComment("hello");
    expect(state.logs).toEqual([
      comment("a"),
      { kind: "comment", id: "new-id", body: "hello", createdAt: "now-stamp" },
    ]);
  });

  it("onRemoveComment drops the matching comment", () => {
    const { state, ops } = host([comment("a"), comment("b")]);
    ops.onRemoveComment("a");
    expect(state.logs).toEqual([comment("b")]);
  });

  it("onEditComment edits via withCommentEdited (body + editedAt stamp)", () => {
    const { state, ops } = host([comment("a")]);
    ops.onEditComment("a", "new");
    expect(state.logs[0]).toEqual({
      id: "a",
      body: "new",
      createdAt: "a-created",
      editedAt: "now-stamp",
    });
  });

  it("onAddCommentReply appends a minted reply", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddCommentReply("a", "re");
    expect((state.logs[0] as CommentEntry).replies).toEqual([
      { kind: "comment", id: "new-id", body: "re", createdAt: "now-stamp" },
    ]);
  });

  it("onEditCommentReply edits the matching reply", () => {
    const { state, ops } = host([comment("a", [comment("r1")])]);
    ops.onEditCommentReply("a", "r1", "new");
    expect((state.logs[0] as CommentEntry).replies?.[0]).toEqual({
      id: "r1",
      body: "new",
      createdAt: "r1-created",
      editedAt: "now-stamp",
    });
  });

  it("onSetCommentImportant marks the matching comment", () => {
    const { state, ops } = host([comment("a")]);
    ops.onSetCommentImportant("a", true);
    expect(state.logs[0]).toMatchObject({ id: "a", important: true });
  });

  it("onSetCommentReplyImportant marks the matching reply", () => {
    const { state, ops } = host([comment("a", [comment("r1")])]);
    ops.onSetCommentReplyImportant("a", "r1", true);
    expect((state.logs[0] as CommentEntry).replies?.[0]).toMatchObject({
      id: "r1",
      important: true,
    });
  });

  it("onRemoveCommentReply drops the matching reply", () => {
    const { state, ops } = host([comment("a", [comment("r1"), comment("r2")])]);
    ops.onRemoveCommentReply("a", "r1");
    expect((state.logs[0] as CommentEntry).replies?.map((r) => r.id)).toEqual([
      "r2",
    ]);
  });

  it("reads getLogs() per call (sees the latest snapshot)", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddComment("first");
    // A subsequent call must build off the updated array, not a stale capture.
    ops.onAddComment("second");
    expect(state.logs.map((e) => ("body" in e ? e.body : e.message))).toEqual([
      "a",
      "first",
      "second",
    ]);
  });

  it("leaves interleaved system entries untouched", () => {
    const { state, ops } = host([sys("s1"), comment("a"), sys("s2")]);
    ops.onEditComment("a", "edited");
    ops.onAddComment("new");
    // System entries survive an edit + add unchanged, in place.
    expect(state.logs[0]).toEqual(sys("s1"));
    expect(state.logs[2]).toEqual(sys("s2"));
    expect((state.logs[1] as CommentEntry).body).toBe("edited");
    expect(state.logs).toHaveLength(4);
  });
});
