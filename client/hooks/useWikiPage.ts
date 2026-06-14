import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
} from "react";
import {
  type CommentOps,
  withCommentEdited,
  withReplyAppended,
  withReplyEdited,
  withReplyRemoved,
} from "../domain/comments";
import type { WikiPage as WikiPageModel } from "../domain/types";
import { navigate } from "../hooks/useRoute";
import { newString } from "../lib/hqid7";
import { store } from "../store";
import type { WikiRef } from "../store/types";

interface Params {
  /** The page name from the `#/wiki/:name` route, or null off that route. */
  name: string | null;
  /** The loaded page, or null while loading / before it exists (SPEC §6.7). */
  page: WikiPageModel | null;
  /** Reconcile the optimistic page write (owned by the route data layer). */
  setWikiPage: Dispatch<SetStateAction<WikiPageModel | null>>;
  /** Drop a row from the Wiki index optimistically (route data layer). */
  setWikiList: Dispatch<SetStateAction<WikiRef[]>>;
  /** Re-sync the day-scoped timeline after a `wiki.*` system message. */
  refreshTimeline: () => Promise<void> | void;
  /** Re-list the Wiki index (used to undo a failed list delete). */
  refreshWikiList: () => Promise<void> | void;
  notify: (text: string, tone?: "info" | "error") => void;
}

export interface WikiPageOps {
  /** Persist the edited body; the store debounces the write. */
  onChangeBody: (body: string) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  /** The Comments-pane callback bundle, pre-bound to the current page. */
  commentOps: CommentOps;
  /** Rename the current page to `newName` (moves the file + navigates). */
  onRename: (newName: string) => void;
  /** Delete the current page and return to the board. */
  onDelete: () => void;
  /** Create a fresh scratch page from the Wiki index (lazy: navigate only). */
  newWikiPage: () => void;
  /** Delete a page from the Wiki index (optimistic row drop + unlink). */
  deleteWikiFromList: (name: string) => void;
}

// The Wiki-page mutation owner (SPEC §6.7), lifted out of App so the renderer's
// "App owns mutations and talks only to the store" rule holds for Wiki too. All
// the current-page edits funnel through one optimistic `persistWiki` (mirrors
// the item `patch`): apply locally, save through the store, reconcile / notify.
// Comments are embedded objects the store treats opaquely, so the renderer mints
// their id + timestamp (like item / meeting comments) via the shared transforms.
export function useWikiPage({
  name,
  page,
  setWikiPage,
  setWikiList,
  refreshTimeline,
  refreshWikiList,
  notify,
}: Params): WikiPageOps {
  // The page to edit from: the loaded one, or a fresh empty page the first edit
  // will create (Obsidian-style). Each callback builds the next full page off it.
  const base = useMemo<WikiPageModel>(
    () => page ?? { name: name ?? "", body: "", tags: [], comments: [] },
    [page, name],
  );

  const persistWiki = useCallback(
    (next: WikiPageModel) => {
      setWikiPage(next);
      store
        .saveWiki(next)
        .then((saved) => {
          setWikiPage(saved);
          // The first save of a new page emits a `wiki.created` system message
          // into the day-scoped log (SPEC §6.7), so re-sync the timeline (cheap;
          // mirrors the item `patch` path). Later edits emit nothing.
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: wiki save failed", err);
          notify("Could not save the wiki page.", "error");
        });
    },
    [notify, refreshTimeline, setWikiPage],
  );

  const onChangeBody = useCallback(
    (body: string) => persistWiki({ ...base, body }),
    [persistWiki, base],
  );
  const onAddTag = useCallback(
    (tag: string) => {
      if (!base.tags.includes(tag))
        persistWiki({ ...base, tags: [...base.tags, tag] });
    },
    [persistWiki, base],
  );
  const onRemoveTag = useCallback(
    (tag: string) =>
      persistWiki({ ...base, tags: base.tags.filter((t) => t !== tag) }),
    [persistWiki, base],
  );

  const commentOps = useMemo<CommentOps>(
    () => ({
      onAddComment: (body) =>
        persistWiki({
          ...base,
          comments: [
            ...base.comments,
            { id: newString(), body, createdAt: new Date().toISOString() },
          ],
        }),
      onRemoveComment: (commentId) =>
        persistWiki({
          ...base,
          comments: base.comments.filter((c) => c.id !== commentId),
        }),
      onEditComment: (commentId, body) =>
        persistWiki({
          ...base,
          comments: withCommentEdited(
            base.comments,
            commentId,
            body,
            new Date().toISOString(),
          ),
        }),
      onAddCommentReply: (commentId, body) =>
        persistWiki({
          ...base,
          comments: withReplyAppended(base.comments, commentId, {
            id: newString(),
            body,
            createdAt: new Date().toISOString(),
          }),
        }),
      onEditCommentReply: (commentId, replyId, body) =>
        persistWiki({
          ...base,
          comments: withReplyEdited(
            base.comments,
            commentId,
            replyId,
            body,
            new Date().toISOString(),
          ),
        }),
      onRemoveCommentReply: (commentId, replyId) =>
        persistWiki({
          ...base,
          comments: withReplyRemoved(base.comments, commentId, replyId),
        }),
    }),
    [persistWiki, base],
  );

  // Rename the current page (SPEC §6.7). A never-saved page (no file yet) is
  // just a route move — the first edit creates it under the new name. An existing
  // page is moved through the store (which unlinks the old file), then navigated
  // to; the route change reloads it at its new name. References elsewhere are left
  // dangling (Obsidian-style). A name already taken is refused (`wiki-rename-conflict`).
  const onRename = useCallback(
    (rawName: string) => {
      const from = name;
      if (from == null) return;
      const to = rawName.trim();
      if (!to || to === from) return;
      if (page === null) {
        navigate(`#/wiki/${encodeURIComponent(to)}`);
        return;
      }
      store
        .renameWiki(from, { ...page, name: to })
        .then(() => navigate(`#/wiki/${encodeURIComponent(to)}`))
        .catch((err) => {
          console.error("Todaily: wiki rename failed", err);
          notify(
            err instanceof Error && err.message.includes("wiki-rename-conflict")
              ? `A wiki page named "${to}" already exists.`
              : "Could not rename the wiki page.",
            "error",
          );
        });
    },
    [notify, name, page],
  );

  // Delete the current page (SPEC §6.7) and return to the board. References
  // elsewhere become unresolved links (Obsidian-style; no vault-wide rewrite).
  const onDelete = useCallback(() => {
    if (name == null) return;
    store
      .removeWiki(name)
      .then(() => {
        // Deleting an existing page emits a `wiki.deleted` system message into
        // the day-scoped log (SPEC §6.7); re-sync the timeline before returning
        // to the board so it shows.
        void refreshTimeline();
        navigate("#/");
      })
      .catch((err) => {
        console.error("Todaily: wiki delete failed", err);
        notify("Could not delete the wiki page.", "error");
      });
  }, [notify, refreshTimeline, name]);

  // Create a fresh scratch page from the Wiki index. The name is a local
  // date+time stamp (`YYYYMMDD-HHMMSS`) — short, time-sortable, and unique enough
  // for quick memos. Creation is Obsidian-style lazy: this only navigates to the
  // (not-yet-existing) page; the empty editor opens and the first edit writes the
  // file, after which it shows up in the index.
  const newWikiPage = useCallback(() => {
    const d = new Date();
    const p = (n: number) => `${n}`.padStart(2, "0");
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    navigate(`#/wiki/${encodeURIComponent(stamp)}`);
  }, []);

  // Delete a page from the Wiki index (optimistic: drop the row, then unlink the
  // file). References elsewhere are left dangling (Obsidian-style), matching
  // `onDelete`. Re-list on failure so a failed delete reappears.
  const deleteWikiFromList = useCallback(
    (target: string) => {
      setWikiList((prev) => prev.filter((r) => r.name !== target));
      store
        .removeWiki(target)
        // Deleting an existing page emits a `wiki.deleted` system message; re-sync
        // the timeline so it shows when the user returns to the Todo/Notes view.
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: wiki delete failed", err);
          notify("Could not delete the wiki page.", "error");
          void refreshWikiList();
        });
    },
    [notify, refreshWikiList, refreshTimeline, setWikiList],
  );

  return {
    onChangeBody,
    onAddTag,
    onRemoveTag,
    commentOps,
    onRename,
    onDelete,
    newWikiPage,
    deleteWikiFromList,
  };
}
