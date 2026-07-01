// Pure array transforms for the threaded comment surface (item / dailyTask / wiki
// Comments panes). Comments live in the entity's unified `logs[]` (a
// `CommentEntry | ItemSystemEntry` union — SPEC#timeline), embedded objects the
// store treats opaquely, so every edit / reply mutation is just a fresh `logs[]`
// handed to the store's generic patch. The transforms map over the whole union
// but only ever touch comment entries (system milestones are read-only and pass
// through untouched). Keeping them here (no React, no id/clock) lets the item,
// dailyTask, and wiki hooks reuse one implementation. Callers mint id / timestamps.

import type { CommentEntry, EntryLog } from "./types";

// Type guard: a log entry is a human comment (vs a read-only system milestone).
// CommentEntry.kind is "comment" or absent (older blobs / replies); only system
// entries carry kind === "system".
export function isCommentEntry(e: EntryLog): e is CommentEntry {
  return e.kind !== "system";
}

// Replace one top-level comment's body (and stamp `editedAt`). Unknown id (or a
// system entry) is a no-op (returns a new array all the same — callers don't
// depend on identity).
export function withCommentEdited(
  logs: EntryLog[],
  commentId: string,
  body: string,
  editedAt: string,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId ? { ...e, body, editedAt } : e,
  );
}

// Append a reply to one comment's one-level thread (creating the array if the
// comment predates the `replies` field).
export function withReplyAppended(
  logs: EntryLog[],
  commentId: string,
  reply: CommentEntry,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId
      ? { ...e, replies: [...(e.replies ?? []), reply] }
      : e,
  );
}

// Replace one reply's body (and stamp `editedAt`) within a comment's thread.
export function withReplyEdited(
  logs: EntryLog[],
  commentId: string,
  replyId: string,
  body: string,
  editedAt: string,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId
      ? {
          ...e,
          replies: (e.replies ?? []).map((r) =>
            r.id === replyId ? { ...r, body, editedAt } : r,
          ),
        }
      : e,
  );
}

// Set the "favorite" mark on one top-level comment (SPEC#timeline). Display-only;
// surfaces as a ⭐ prefix in the entity's serialized log. Unknown id / system
// entry is a no-op.
export function withCommentImportant(
  logs: EntryLog[],
  commentId: string,
  important: boolean,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId ? { ...e, important } : e,
  );
}

// Set the "favorite" mark on one reply within a comment's thread.
export function withReplyImportant(
  logs: EntryLog[],
  commentId: string,
  replyId: string,
  important: boolean,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId
      ? {
          ...e,
          replies: (e.replies ?? []).map((r) =>
            r.id === replyId ? { ...r, important } : r,
          ),
        }
      : e,
  );
}

// Drop one reply from a comment's thread.
export function withReplyRemoved(
  logs: EntryLog[],
  commentId: string,
  replyId: string,
): EntryLog[] {
  return logs.map((e) =>
    isCommentEntry(e) && e.id === commentId
      ? { ...e, replies: (e.replies ?? []).filter((r) => r.id !== replyId) }
      : e,
  );
}

// The callback bundle a Comments pane needs from its host. Identity-free (the
// host has already bound the owning item / dailyTask / wiki page), so the same
// shape serves all three surfaces — App builds one per entity and hands it down
// as a single prop instead of six.
export interface CommentOps {
  onAddComment: (body: string) => void;
  onRemoveComment: (commentId: string) => void;
  onEditComment: (commentId: string, body: string) => void;
  onSetCommentImportant: (commentId: string, important: boolean) => void;
  onSetCommentReplyImportant: (
    commentId: string,
    replyId: string,
    important: boolean,
  ) => void;
  onAddCommentReply: (commentId: string, body: string) => void;
  onEditCommentReply: (
    commentId: string,
    replyId: string,
    body: string,
  ) => void;
  onRemoveCommentReply: (commentId: string, replyId: string) => void;
}

// Build a `CommentOps` bundle from a host that has bound the owning entity. The
// six mutations are all "read the current logs, hand a fresh array to the host"
// — so the item hook, the dailyTask hook, and the wiki hook share this one
// implementation instead of three near-copies. `getLogs` reads the entity's full
// `logs[]` (comments interleaved with read-only system entries) per call, `apply`
// performs the host's optimistic write of the whole array, and `newId` / `now`
// are injected to keep this React- and clock-free (unit-testable). System entries
// are preserved untouched: add appends a comment, the rest match by comment id.
export function makeCommentOps(deps: {
  getLogs: () => EntryLog[];
  apply: (logs: EntryLog[]) => void;
  newId: () => string;
  now: () => string;
}): CommentOps {
  const { getLogs, apply, newId, now } = deps;
  return {
    onAddComment: (body) =>
      apply([
        ...getLogs(),
        { kind: "comment", id: newId(), body, createdAt: now() },
      ]),
    onRemoveComment: (commentId) =>
      apply(getLogs().filter((e) => e.id !== commentId)),
    onEditComment: (commentId, body) =>
      apply(withCommentEdited(getLogs(), commentId, body, now())),
    onSetCommentImportant: (commentId, important) =>
      apply(withCommentImportant(getLogs(), commentId, important)),
    onSetCommentReplyImportant: (commentId, replyId, important) =>
      apply(withReplyImportant(getLogs(), commentId, replyId, important)),
    onAddCommentReply: (commentId, body) =>
      apply(
        withReplyAppended(getLogs(), commentId, {
          kind: "comment",
          id: newId(),
          body,
          createdAt: now(),
        }),
      ),
    onEditCommentReply: (commentId, replyId, body) =>
      apply(withReplyEdited(getLogs(), commentId, replyId, body, now())),
    onRemoveCommentReply: (commentId, replyId) =>
      apply(withReplyRemoved(getLogs(), commentId, replyId)),
  };
}
