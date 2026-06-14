import { describe, expect, it } from "vitest";
import {
  makeCommentOps,
  withCommentEdited,
  withReplyAppended,
  withReplyEdited,
  withReplyRemoved,
} from "./comments";
import type { CommentEntry } from "./types";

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
    expect(next[0].replies).toEqual([reply]);
  });

  it("appends to an existing thread", () => {
    const comments = [comment("a", [comment("r1")])];
    const next = withReplyAppended(comments, "a", comment("r2"));
    expect(next[0].replies?.map((r) => r.id)).toEqual(["r1", "r2"]);
  });
});

describe("withReplyEdited", () => {
  it("replaces the matching reply's body and stamps editedAt", () => {
    const comments = [comment("a", [comment("r1"), comment("r2")])];
    const next = withReplyEdited(comments, "a", "r2", "new", "t");
    expect(next[0].replies?.[1]).toEqual({
      id: "r2",
      body: "new",
      createdAt: "r2-created",
      editedAt: "t",
    });
    expect(next[0].replies?.[0].body).toBe("r1"); // sibling untouched
  });
});

describe("withReplyRemoved", () => {
  it("drops the matching reply from the thread", () => {
    const comments = [comment("a", [comment("r1"), comment("r2")])];
    const next = withReplyRemoved(comments, "a", "r1");
    expect(next[0].replies?.map((r) => r.id)).toEqual(["r2"]);
  });

  it("is a no-op for a comment with no replies", () => {
    const comments = [comment("a")];
    expect(withReplyRemoved(comments, "a", "r1")[0].replies).toEqual([]);
  });
});

describe("makeCommentOps", () => {
  // A host that holds a mutable comments array; `apply` swaps it in (mirroring an
  // item/meeting/wiki optimistic write). Injected `newId`/`now` are fixed so the
  // minted ids + timestamps are deterministic.
  function host(initial: CommentEntry[] = []) {
    const state = { comments: initial };
    const ops = makeCommentOps({
      getComments: () => state.comments,
      apply: (comments) => {
        state.comments = comments;
      },
      newId: () => "new-id",
      now: () => "now-stamp",
    });
    return { state, ops };
  }

  it("onAddComment appends a freshly minted comment", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddComment("hello");
    expect(state.comments).toEqual([
      comment("a"),
      { id: "new-id", body: "hello", createdAt: "now-stamp" },
    ]);
  });

  it("onRemoveComment drops the matching comment", () => {
    const { state, ops } = host([comment("a"), comment("b")]);
    ops.onRemoveComment("a");
    expect(state.comments).toEqual([comment("b")]);
  });

  it("onEditComment edits via withCommentEdited (body + editedAt stamp)", () => {
    const { state, ops } = host([comment("a")]);
    ops.onEditComment("a", "new");
    expect(state.comments[0]).toEqual({
      id: "a",
      body: "new",
      createdAt: "a-created",
      editedAt: "now-stamp",
    });
  });

  it("onAddCommentReply appends a minted reply", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddCommentReply("a", "re");
    expect(state.comments[0].replies).toEqual([
      { id: "new-id", body: "re", createdAt: "now-stamp" },
    ]);
  });

  it("onEditCommentReply edits the matching reply", () => {
    const { state, ops } = host([comment("a", [comment("r1")])]);
    ops.onEditCommentReply("a", "r1", "new");
    expect(state.comments[0].replies?.[0]).toEqual({
      id: "r1",
      body: "new",
      createdAt: "r1-created",
      editedAt: "now-stamp",
    });
  });

  it("onRemoveCommentReply drops the matching reply", () => {
    const { state, ops } = host([comment("a", [comment("r1"), comment("r2")])]);
    ops.onRemoveCommentReply("a", "r1");
    expect(state.comments[0].replies?.map((r) => r.id)).toEqual(["r2"]);
  });

  it("reads getComments() per call (sees the latest snapshot)", () => {
    const { state, ops } = host([comment("a")]);
    ops.onAddComment("first");
    // A subsequent call must build off the updated array, not a stale capture.
    ops.onAddComment("second");
    expect(state.comments.map((c) => c.body)).toEqual(["a", "first", "second"]);
  });
});
