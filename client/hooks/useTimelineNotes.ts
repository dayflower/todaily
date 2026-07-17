import { type RefObject, useMemo } from "react";
import type { ComposerHandle } from "../components/Composer";
import { store } from "../store";

interface Params {
  notify: (text: string, tone?: "info" | "error") => void;
  refreshTimeline: () => Promise<void>;
  /** The single capture surface — note edits return focus to it. */
  composerRef: RefObject<ComposerHandle | null>;
}

// Activity-log note + reply mutators (SPEC#timeline). Every one of them only
// touches user entries (or their one-level `replies`) in the unified log, so
// they share one `timelineOp` factory: run the store write, re-sync just the
// timeline on success (running `after` first — e.g. returning focus to the
// composer), and toast on failure. One `useMemo` builds the whole bundle so
// each callback keeps a stable identity while `refreshTimeline` / `notify` do.
export function useTimelineNotes({
  notify,
  refreshTimeline,
  composerRef,
}: Params) {
  return useMemo(() => {
    const timelineOp =
      <A extends unknown[]>(
        op: (...args: A) => Promise<unknown>,
        label: string,
        toast: string,
        after?: () => void,
      ) =>
      (...args: A) => {
        op(...args)
          .then(() => {
            void refreshTimeline();
            after?.();
          })
          .catch((err) => {
            console.error(`Todaily: ${label} failed`, err);
            notify(toast, "error");
          });
      };
    return {
      editNote: timelineOp(
        (id: string, body: string) => store.editLog(id, body),
        "edit note",
        "Could not edit note.",
        // Return focus to the composer (the single capture surface) so the
        // user keeps typing where new entries land.
        () => composerRef.current?.focus(),
      ),
      removeNote: timelineOp(
        (id: string) => store.removeLog(id),
        "delete note",
        "Could not delete note.",
      ),
      // The "favorite" mark on a note is display-only.
      setNoteImportant: timelineOp(
        (id: string, important: boolean) =>
          store.setLogImportant(id, important),
        "mark note",
        "Could not update note.",
      ),
      addNoteReply: timelineOp(
        (parentId: string, body: string) =>
          store.appendLogReply(parentId, body),
        "add reply",
        "Could not add reply.",
      ),
      editNoteReply: timelineOp(
        (parentId: string, replyId: string, body: string) =>
          store.editLogReply(parentId, replyId, body),
        "edit reply",
        "Could not edit reply.",
      ),
      removeNoteReply: timelineOp(
        (parentId: string, replyId: string) =>
          store.removeLogReply(parentId, replyId),
        "delete reply",
        "Could not delete reply.",
      ),
      setNoteReplyImportant: timelineOp(
        (parentId: string, replyId: string, important: boolean) =>
          store.setLogReplyImportant(parentId, replyId, important),
        "mark reply",
        "Could not update reply.",
      ),
    };
  }, [refreshTimeline, notify, composerRef]);
}
