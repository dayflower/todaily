// Pure array transforms for the threaded comment surface (item / meeting / wiki
// Comments panes). Comments are embedded objects the store treats opaquely, so
// every edit / reply mutation is just a fresh `comments[]` handed to the store's
// generic patch. Keeping the transforms here (no React, no id/clock) lets the
// item hook, the meeting hook, and App's wiki path all reuse one implementation
// and keeps them unit-testable. Callers mint the new `id` / timestamps.

import type { CommentEntry } from "./types";

// Replace one top-level comment's body (and stamp `editedAt`). Unknown id is a
// no-op (returns a new array all the same — callers don't depend on identity).
export function withCommentEdited(
  comments: CommentEntry[],
  commentId: string,
  body: string,
  editedAt: string,
): CommentEntry[] {
  return comments.map((c) =>
    c.id === commentId ? { ...c, body, editedAt } : c,
  );
}

// Append a reply to one comment's one-level thread (creating the array if the
// comment predates the `replies` field).
export function withReplyAppended(
  comments: CommentEntry[],
  commentId: string,
  reply: CommentEntry,
): CommentEntry[] {
  return comments.map((c) =>
    c.id === commentId ? { ...c, replies: [...(c.replies ?? []), reply] } : c,
  );
}

// Replace one reply's body (and stamp `editedAt`) within a comment's thread.
export function withReplyEdited(
  comments: CommentEntry[],
  commentId: string,
  replyId: string,
  body: string,
  editedAt: string,
): CommentEntry[] {
  return comments.map((c) =>
    c.id === commentId
      ? {
          ...c,
          replies: (c.replies ?? []).map((r) =>
            r.id === replyId ? { ...r, body, editedAt } : r,
          ),
        }
      : c,
  );
}

// Drop one reply from a comment's thread.
export function withReplyRemoved(
  comments: CommentEntry[],
  commentId: string,
  replyId: string,
): CommentEntry[] {
  return comments.map((c) =>
    c.id === commentId
      ? { ...c, replies: (c.replies ?? []).filter((r) => r.id !== replyId) }
      : c,
  );
}

// The callback bundle a Comments pane needs from its host. Identity-free (the
// host has already bound the owning item / meeting / wiki page), so the same
// shape serves all three surfaces — App builds one per entity and hands it down
// as a single prop instead of six.
export interface CommentOps {
  onAddComment: (body: string) => void;
  onRemoveComment: (commentId: string) => void;
  onEditComment: (commentId: string, body: string) => void;
  onAddCommentReply: (commentId: string, body: string) => void;
  onEditCommentReply: (
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  onRemoveCommentReply: (commentId: string, replyId: string) => void;
}

// Build a `CommentOps` bundle from a host that has bound the owning entity. The
// six mutations are all "read the current comments, hand a fresh array to the
// host" — so the item hook, the meeting hook, and the wiki hook share this one
// implementation instead of three near-copies. `getComments` is read per call
// (latest snapshot), `apply` performs the host's optimistic write, and
// `newId` / `now` are injected to keep this React- and clock-free (unit-testable).
export function makeCommentOps(deps: {
  getComments: () => CommentEntry[];
  apply: (comments: CommentEntry[]) => void;
  newId: () => string;
  now: () => string;
}): CommentOps {
  const { getComments, apply, newId, now } = deps;
  return {
    onAddComment: (body) =>
      apply([...getComments(), { id: newId(), body, createdAt: now() }]),
    onRemoveComment: (commentId) =>
      apply(getComments().filter((c) => c.id !== commentId)),
    onEditComment: (commentId, body) =>
      apply(withCommentEdited(getComments(), commentId, body, now())),
    onAddCommentReply: (commentId, body) =>
      apply(
        withReplyAppended(getComments(), commentId, {
          id: newId(),
          body,
          createdAt: now(),
        }),
      ),
    onEditCommentReply: (commentId, replyId, body) =>
      apply(withReplyEdited(getComments(), commentId, replyId, body, now())),
    onRemoveCommentReply: (commentId, replyId) =>
      apply(withReplyRemoved(getComments(), commentId, replyId)),
  };
}
