import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { type CommentOps, makeCommentOps } from "../domain/comments";
import type { WikiPage as WikiPageModel } from "../domain/types";
import { navigate } from "../hooks/useRoute";
import { newString } from "../lib/hqid7";
import { store } from "../store";
import type { WikiRef } from "../store/types";

interface Params {
  /** The page name from the `#/wiki/:name` route, or null off that route. */
  name: string | null;
  /** The loaded page, or null while loading / before it exists (SPEC#wiki). */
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
  /** Toggle the current page's `starred` flag (the page header's star). */
  onToggleStar: () => void;
  /** Toggle a page's star from the Wiki index row (loads it, flips, re-saves). */
  toggleWikiStarInList: (name: string, current: boolean) => void;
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

// The Wiki-page mutation owner (SPEC#wiki), lifted out of App so the renderer's
// "App owns mutations and talks only to the store" rule holds for Wiki too. All
// the current-page edits funnel through one optimistic `persistWiki` (mirrors
// the item `patch`): apply locally, save through the store, reconcile / notify.
// Comments are embedded objects the store treats opaquely, so the renderer mints
// their id + timestamp (like item / dailyTask comments) via the shared transforms.
export function useWikiPage({
  name,
  page,
  setWikiPage,
  setWikiList,
  refreshTimeline,
  refreshWikiList,
  notify,
}: Params): WikiPageOps {
  const confirm = useConfirm();
  // The page to edit from: the loaded one, or a fresh empty page the first edit
  // will create (Obsidian-style). Each callback builds the next full page off it.
  const base = useMemo<WikiPageModel>(
    () =>
      page ?? {
        name: name ?? "",
        body: "",
        tags: [],
        logs: [],
        starred: false,
      },
    [page, name],
  );
  // The mutation callbacks below build the next full page off the CURRENT page,
  // never a captured snapshot. Each `saveWiki` sends the whole page (no field
  // merge, unlike the item `patch`), so a callback closing over a stale `base`
  // would silently clobber fields another write just changed. The worst offender
  // is the debounced Markdown body editor: its `onChange` fires long after it was
  // bound (mount-normalization, later edits), and a snapshot-bound one would
  // re-save the page with a pre-toggle `starred` / `tags`, wiping the star
  // (SPEC#wiki). Reading the latest page through a ref keeps every write current.
  const baseRef = useRef(base);
  baseRef.current = base;

  const persistWiki = useCallback(
    (next: WikiPageModel) => {
      setWikiPage(next);
      store
        .saveWiki(next)
        .then((saved) => {
          setWikiPage(saved);
          // The first save of a new page emits a `wiki.created` system message
          // into the day-scoped log (SPEC#wiki), so re-sync the timeline (cheap;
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

  // Stable callbacks that read the latest page from `baseRef` (see above), so the
  // editor's debounced `onChange` isn't re-bound on every page change — its timer
  // survives across renders and, when it fires, merges the body onto the current
  // page rather than a pre-toggle snapshot.
  const onChangeBody = useCallback(
    (body: string) => persistWiki({ ...baseRef.current, body }),
    [persistWiki],
  );
  const onAddTag = useCallback(
    (tag: string) => {
      const cur = baseRef.current;
      if (!cur.tags.includes(tag))
        persistWiki({ ...cur, tags: [...cur.tags, tag] });
    },
    [persistWiki],
  );
  const onRemoveTag = useCallback(
    (tag: string) => {
      const cur = baseRef.current;
      persistWiki({ ...cur, tags: cur.tags.filter((t) => t !== tag) });
    },
    [persistWiki],
  );
  // Toggle the current page's star (the page header). Routes through `persistWiki`
  // like tags, so `saveWiki` dual-writes a `wiki.starred` milestone (SPEC#wiki).
  const onToggleStar = useCallback(
    () =>
      persistWiki({ ...baseRef.current, starred: !baseRef.current.starred }),
    [persistWiki],
  );

  const commentOps = useMemo<CommentOps>(
    () =>
      makeCommentOps({
        getLogs: () => baseRef.current.logs,
        apply: (logs) => persistWiki({ ...baseRef.current, logs }),
        newId: newString,
        now: () => new Date().toISOString(),
      }),
    [persistWiki],
  );

  // Rename the current page (SPEC#wiki). A never-saved page (no file yet) is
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

  // Delete the current page (SPEC#wiki) and return to the board. References
  // elsewhere become unresolved links (Obsidian-style; no vault-wide rewrite).
  const onDelete = useCallback(() => {
    if (name == null) return;
    confirm({ title: `Delete "${name}"?`, tone: "danger" }).then((ok) => {
      if (!ok) return;
      store
        .removeWiki(name)
        .then(() => {
          // Deleting an existing page emits a `wiki.deleted` system message into
          // the day-scoped log (SPEC#wiki); re-sync the timeline before returning
          // to the board so it shows.
          void refreshTimeline();
          navigate("#/");
        })
        .catch((err) => {
          console.error("Todaily: wiki delete failed", err);
          notify("Could not delete the wiki page.", "error");
        });
    });
  }, [confirm, notify, refreshTimeline, name]);

  // Create a fresh scratch page from the Wiki index. The name is a local
  // date+time stamp (`YYYYMMDD HHMMSS`) — short, time-sortable, and unique enough
  // for quick memos. Creation is Obsidian-style lazy: this only navigates to the
  // (not-yet-existing) page; the empty editor opens and the first edit writes the
  // file, after which it shows up in the index.
  const newWikiPage = useCallback(() => {
    const d = new Date();
    const p = (n: number) => `${n}`.padStart(2, "0");
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    navigate(`#/wiki/${encodeURIComponent(stamp)}`);
  }, []);

  // Delete a page from the Wiki index (optimistic: drop the row, then unlink the
  // file). References elsewhere are left dangling (Obsidian-style), matching
  // `onDelete`. Re-list on failure so a failed delete reappears.
  const deleteWikiFromList = useCallback(
    (target: string) => {
      confirm({ title: `Delete "${target}"?`, tone: "danger" }).then((ok) => {
        if (!ok) return;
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
      });
    },
    [confirm, notify, refreshWikiList, refreshTimeline, setWikiList],
  );

  // Toggle a page's star from the Wiki index row. The index carries only the
  // lightweight `WikiRef` (no body), so load the full page, flip `starred`, and
  // re-save it (which dual-writes the `wiki.starred` milestone). Optimistically
  // flip the row first; on failure re-list to restore the truth.
  const toggleWikiStarInList = useCallback(
    (target: string, current: boolean) => {
      setWikiList((prev) =>
        prev.map((r) => (r.name === target ? { ...r, starred: !current } : r)),
      );
      store
        .getWiki(target)
        .then((p) => {
          // A listed page always has a file; if it raced with a delete, the save
          // can't happen — undo the optimistic row flip by re-listing so the UI
          // matches disk (rather than showing a star that never persisted).
          if (!p) {
            void refreshWikiList();
            return;
          }
          return store
            .saveWiki({ ...p, starred: !current })
            .then(() => refreshTimeline());
        })
        .catch((err) => {
          console.error("Todaily: wiki star failed", err);
          notify("Could not update the wiki page.", "error");
          void refreshWikiList();
        });
    },
    [notify, refreshTimeline, refreshWikiList, setWikiList],
  );

  return {
    onChangeBody,
    onAddTag,
    onRemoveTag,
    onToggleStar,
    toggleWikiStarInList,
    commentOps,
    onRename,
    onDelete,
    newWikiPage,
    deleteWikiFromList,
  };
}
