import { useCallback, useEffect, useRef, useState } from "react";
import "./index.css";
import { ArchivedView } from "./components/ArchivedView";
import { BoardPane } from "./components/BoardPane";
import type { ComposerHandle } from "./components/Composer";
import { DailyNotesPage } from "./components/DailyNotesPage";
import { DayGreeting } from "./components/DayGreeting";
import { DetailPage } from "./components/DetailPage";
import { HintBar } from "./components/HintBar";
import { HorizonView } from "./components/HorizonView";
import { KanbanView } from "./components/KanbanView";
import { ListView } from "./components/ListView";
import { MeetingPage } from "./components/MeetingPage";
import { MeetingPane } from "./components/MeetingPane";
import { Rail } from "./components/Rail";
import { ResizeHandle } from "./components/ResizeHandle";
import { SettingsScreen } from "./components/SettingsScreen";
import { ShortcutHelp } from "./components/ShortcutHelp";
import { TagSearchPage } from "./components/TagSearchPage";
import { TagsIndexPage } from "./components/TagsIndexPage";
import { TimelinePane } from "./components/TimelinePane";
import { TitleBar } from "./components/TitleBar";
import { WikiListPage } from "./components/WikiListPage";
import { WikiPage } from "./components/WikiPage";
import {
  withCommentEdited,
  withReplyAppended,
  withReplyEdited,
  withReplyRemoved,
} from "./domain/comments";
import type { Filters } from "./domain/selectors";
import type {
  Horizon,
  MainMode,
  View,
  WikiPage as WikiPageModel,
} from "./domain/types";
import { useBoardDerivations } from "./hooks/useBoardDerivations";
import { useKeyboardNavigation } from "./hooks/useKeyboardNavigation";
import { useLazyRouteData } from "./hooks/useLazyRouteData";
import { navigate, useRoute } from "./hooks/useRoute";
import { useToast } from "./hooks/useToast";
import { useTodaylyData } from "./hooks/useTodaylyData";
import { newString } from "./lib/hqid7";
import { isMac } from "./lib/platform";
import type { HintRegion } from "./lib/shortcuts";
import { useDragResize } from "./lib/useDragResize";
import { usePersistentToggle } from "./lib/usePersistentToggle";
import { store } from "./store";
import type { AppSettings } from "./store/types";

export function App() {
  // Collapse the TODO board so the activity log gets full height (SPEC §5.10).
  const [boardCollapsed, setBoardCollapsed] = useState(false);
  // Collapse the Sub pane to just its header bar — ONE shared flag for both
  // the activity log (timeline + composer, Todo/Notes) and the document-page
  // Comments panes (Detail/Wiki/Meeting), so "hide the Sub pane" is a single
  // preference. Hands the freed space to whatever's above (board / notes / body);
  // the mirror of `boardCollapsed`. Persisted like the other pane prefs.
  const [subPaneCollapsed, toggleBottom, setSubPaneCollapsed] =
    usePersistentToggle("todaily.subPaneCollapsed");
  // Whether the timeline shows system "milestone" lines (item / meeting / wiki
  // events) alongside the user's notes. A view preference (default on),
  // persisted like the other pane prefs; the toggle lives in the Activity
  // header (TimelinePane). When off, system entries are filtered out of the
  // rendered timeline AND the keyboard-cursor order, so the cursor can't land
  // on a hidden line.
  const [showSystemMessages, toggleSystemMessages] = usePersistentToggle(
    "todaily.showSystemMessages",
    { defaultValue: true, storedTruthy: "not-false" },
  );
  // Drag-resizable pane boundaries (persisted to localStorage). The Rail width
  // and Composer height stay fixed by design, so only the Meetings-pane width
  // and the Sub pane (comments / activity log) height are adjustable.
  const meetingsResize = useDragResize({
    storageKey: "todaily.meetingsWidth",
    fallback: 240,
    axis: "x",
    min: 180,
    max: 560,
    sign: -1,
  });
  // The bottom Sub pane shared by every surface: the board-mode
  // activity log AND the document-style pages (Daily notes, Detail, Meeting,
  // Wiki). It's anchored to the window bottom (the board / document fills the
  // space above it), so dragging the boundary up grows it (sign -1); the pinned
  // Composer inside keeps its fixed height.
  const subPaneResize = useDragResize({
    storageKey: "todaily.subPaneHeight",
    fallback: 280,
    axis: "y",
    min: 120,
    max: () => Math.round(window.innerHeight * 0.7),
    sign: -1,
  });
  // Show/hide the right-hand Meeting pane (toggled from the Rail), persisted
  // like the pane sizes. Defaults to visible.
  const [meetingsVisible, toggleMeetings, setMeetingsVisible] =
    usePersistentToggle("todaily.meetingsVisible", {
      defaultValue: true,
      storedTruthy: "not-false",
    });
  // The Main pane's mode (PLAN-DAILY-NOTES Phase 4): `todo` shows the activity
  // log with the floating TODO board, `notes` swaps the whole column for the
  // full-page daily-notes document (like the Meeting notes view). Renderer-only
  // state — not persisted; defaults to `todo` on launch.
  const [mode, setMode] = useState<MainMode>("todo");
  // Minutes worked in the session the most recent EOD just closed (PLAN-WORKDAY
  // §6.1), for the post-EOD greeting. Set on EOD, cleared on undo / start-day.
  const [lastWorkedMinutes, setLastWorkedMinutes] = useState<number | null>(
    null,
  );
  // The composer is the single capture surface (SPEC §5.10); the global hotkey
  // focuses it (SPEC §6.3). `pendingCapture` defers the focus until the board
  // (and thus the composer) is rendered after the hotkey navigates back from a
  // detail page or the loading state.
  const composerRef = useRef<ComposerHandle>(null);
  const [pendingCapture, setPendingCapture] = useState(false);
  // Keyboard shortcuts (SPEC §6.x): `showHelp` drives the ⌘? cheat-sheet overlay;
  // `meetingRegisterSignal` is bumped by ⌘⇧M to pop the Meetings-pane register
  // popover (which owns its own open/close state); `pendingComposerFocus` defers
  // the ⌘↩ "focus the composer" until the Sub pane has expanded and rendered.
  const [showHelp, setShowHelp] = useState(false);
  const [meetingRegisterSignal, setMeetingRegisterSignal] = useState(0);
  const [pendingComposerFocus, setPendingComposerFocus] = useState(false);

  // Transient notification (write-failure rollback, end-of-day result). Auto-clears.
  const { toast, notify } = useToast();

  // Pull the full dataset (items + timeline) from the store into state — used
  // for the initial load and to re-sync after a main-initiated mutation (SPEC
  // §4.4). The timeline is folded in here so end-of-day / restore broadcasts
  // refresh it too.
  // Respond to the global quick-capture hotkey (SPEC §6.3): show the active
  // board (leaving the detail page / Archived view) and flag the composer — the
  // single capture surface (SPEC §5.10) — to be focused once it has rendered.
  // Passed into `useTodaylyData`, which subscribes it alongside the store.
  const focusCapture = useCallback(() => {
    navigate("#/");
    setArchived(false);
    // The composer (the single capture surface) is hosted by the Todo (TimelinePane)
    // and Notes (DailyNotesPage) views but NOT the Wiki / Tags index, so fall back
    // to Todo when capturing from those; the other two are left as-is. Then reveal
    // the board and flag the composer to focus.
    setMode((m) => (m === "wiki" || m === "tags" ? "todo" : m));
    setBoardCollapsed(false);
    // Expand the Sub pane so the composer (the capture surface) is mounted
    // and focusable; a collapsed pane hides it.
    setSubPaneCollapsed(false);
    setPendingCapture(true);
  }, [setSubPaneCollapsed]);

  const [view, setView] = useState<View>("list");
  const [horizon, setHorizon] = useState<Horizon>("today");
  // Whether the all-horizons board also shows subtasks (each in its own horizon
  // column, with a breadcrumb back to its project). Off by default — the board
  // stays a top-level planning overview unless the user opts in (SPEC §3.4).
  const [showHorizonSubtasks, setShowHorizonSubtasks] = useState(false);
  const [filters, setFilters] = useState<Filters>({
    starredOnly: false,
  });
  // The read-only Archived view is a separate lens, orthogonal to list/kanban.
  // Archived items live in the Markdown file tree, not in `items` (PLAN-FILE-
  // STORAGE Phase 6); the index rows + an archived item's on-demand DetailPage
  // are loaded by `useLazyRouteData` below.
  const [archived, setArchived] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // The id of the row in inline-edit mode (PLAN-KEYBOARD Phase A): set for a
  // freshly created item (quick-add) AND by the `Enter`/`e` keyboard rename, so
  // create-then-edit and key-then-edit share one App-owned path. ItemRow enters
  // edit mode when its id matches; on commit/cancel it calls back to clear this.
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  // The keyboard cursor (PLAN-KEYBOARD Layer 2): the id of the cursored board
  // row (not an index — so it survives list changes; a re-resolve effect below
  // keeps it valid). `null` until the first arrow press or hover lands it.
  // The board keyboard cursor (PLAN-KEYBOARD Layer 2): an id, not an index — so it
  // survives list changes. Stays App-owned (not in `useKeyboardNavigation`) because
  // the day-scoped data hook's `quickAdd`, constructed before the keyboard hook,
  // seeds it; the keyboard hook takes it as a prop. `null` until the first arrow /
  // pointer lands it.
  const [cursorId, setCursorId] = useState<string | null>(null);
  // Settings modal (PLAN-FILE-STORAGE Phase 5.1): `settingsOpen` toggles the
  // dialog; its contents (`settings`) are loaded on demand by `useLazyRouteData`.
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Remember the last list/kanban view so leaving the all-horizons board
  // returns to whichever board the user was last on.
  const lastBoardView = useRef<View>("list");
  const changeView = useCallback((v: View) => {
    if (v !== "horizon") lastBoardView.current = v;
    setView(v);
    setArchived(false); // picking a view leaves the Archived selection
  }, []);

  // Picking a horizon also drops out of the all-horizons board back to the
  // last list/kanban view, so the tabs double as an exit from horizon mode.
  // It also leaves Archived — horizons and Archived are one selection group.
  const selectHorizon = useCallback((h: Horizon) => {
    setHorizon(h);
    setView((v) => (v === "horizon" ? lastBoardView.current : v));
    setArchived(false);
  }, []);

  const {
    detailId,
    wikiName,
    meetingId,
    tagName,
    wikiListVisible,
    tagsIndexVisible,
    railMode,
  } = useRoute(mode, settingsOpen);

  // The day-scoped data layer: items / timeline / meetings / daily-notes /
  // session state + the initial load / store-changed re-sync + every optimistic
  // mutator over them. App passes in the wiring (notify, current view/horizon,
  // and the inline-edit / cursor / expanded setters quick-add touches); the
  // workday + restore flows stay in App (they also touch the archived index).
  const {
    items,
    timeline,
    meetings,
    dailyNotes,
    session,
    loading,
    refresh,
    refreshTimeline,
    itemsRef,
    meetingsRef,
    changeStatus,
    changeHorizon,
    promoteItem,
    changeSize,
    addTag,
    removeTag,
    changeDescription,
    changeNotes,
    addComment,
    removeComment,
    editComment,
    addCommentReply,
    editCommentReply,
    removeCommentReply,
    toggleStar,
    toggleDone,
    renameItem,
    deleteItem,
    moveCard,
    moveHorizon,
    reorder,
    addSubitem,
    quickAdd,
    quickAddSubitem,
    editNote,
    removeNote,
    addNoteReply,
    editNoteReply,
    removeNoteReply,
    saveDailyNotes,
    addMeetingsList,
    changeMeetingNotes,
    addMeetingTag,
    removeMeetingTag,
    addMeetingComment,
    removeMeetingComment,
    editMeetingComment,
    addMeetingCommentReply,
    editMeetingCommentReply,
    removeMeetingCommentReply,
    toggleMeetingDone,
    renameMeeting,
    deleteMeeting,
    onSend,
    onAddTodo,
  } = useTodaylyData({
    notify,
    view,
    horizon,
    setEditingItemId,
    setCursorId,
    setExpanded,
    composerRef,
    focusCapture,
  });

  // The keyboard dispatcher reads the current record (and snapshots for confirms)
  // via the live `items` / `meetings` mirrors the data layer already maintains for
  // its own mutators — reused here rather than App keeping a duplicate ref.

  // On-demand store reads keyed off the active route / visible mode (archived
  // index + detail, Wiki page, tag search, Tags / Wiki indexes, Settings). The
  // optimistic write mutators stay in App and reconcile via the returned setters.
  const {
    archivedRefs,
    setArchivedRefs,
    refreshArchived,
    archivedDetail,
    wikiPage,
    setWikiPage,
    wikiLoading,
    tagResult,
    tagLoading,
    tagList,
    tagListLoading,
    wikiList,
    setWikiList,
    wikiListLoading,
    refreshWikiList,
    settings,
    setSettings,
    settingsLoading,
  } = useLazyRouteData({
    detailId,
    wikiName,
    tagName,
    tagsIndexVisible,
    wikiListVisible,
    settingsOpen,
    archived,
    items,
    notify,
  });
  // The Composer send/newline key assignment (defaults to Enter-sends until the
  // settings load on mount).
  const enterToSend = settings?.enterToSend ?? true;

  // Pure render-derived projections over the data + UI state (board item set /
  // row orders / Kanban grid, cursor-validity orders, sub-todo maps, occupancy,
  // summary, and the active route's item / meeting / comment list). The keyboard
  // ref mirrors + cursor effects below consume these.
  const {
    boardItems,
    boardNodes,
    boardOrder,
    kanbanGridIds,
    boardCursorOrder,
    visibleTimeline,
    timelineOrder,
    meetingOrder,
    commentOrder,
    subStats,
    subItems,
    horizonStatus,
    parentById,
    boardSummary,
    detailItem,
    meetingItem,
    activeComments,
    detailParent,
  } = useBoardDerivations({
    items,
    filters,
    horizon,
    view,
    showHorizonSubtasks,
    expanded,
    timeline,
    showSystemMessages,
    meetings,
    archived,
    archivedRefCount: archivedRefs.length,
    detailId,
    meetingId,
    wikiName,
    archivedDetail,
    wikiPage,
  });

  // Persist a whole Wiki page (SPEC §6.7). Optimistic like `patch`: apply the
  // next page locally, write it through the store (which owns the file), then
  // reconcile with the authoritative page it returns. The Wiki view edits body /
  // tags / comments through the derived callbacks below, each of which builds the
  // next full page (the store has no in-memory page state to read-modify-write).
  const persistWiki = useCallback(
    (next: WikiPageModel) => {
      setWikiPage(next);
      store
        .saveWiki(next)
        .then((page) => {
          setWikiPage(page);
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

  // Rename the current Wiki page (SPEC §6.7). A never-saved page (no file yet)
  // is just a route move — the first edit creates it under the new name. An
  // existing page is moved through the store (which unlinks the old file), then
  // navigated to; the route change reloads the page at its new name. References
  // elsewhere are left dangling (Obsidian-style). A name already taken by a
  // different page is refused (`wiki-rename-conflict`).
  const renameWiki = useCallback(
    (from: string, page: WikiPageModel | null, rawName: string) => {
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
    [notify],
  );

  // Delete the current Wiki page (SPEC §6.7) and return to the board. References
  // elsewhere become unresolved links (Obsidian-style; no vault-wide rewrite).
  const removeWiki = useCallback(
    (name: string) => {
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
    },
    [notify, refreshTimeline],
  );

  // Open a page from the Wiki index (`#/wiki/:name`).
  const openWiki = useCallback(
    (name: string) => navigate(`#/wiki/${encodeURIComponent(name)}`),
    [],
  );

  // Open a tag's cross-cutting search page (`#/tag/:name`) — from a Tags-index
  // row (clicking a `#foo` token in an editor navigates here via MarkdownEditor).
  const openTag = useCallback(
    (tag: string) => navigate(`#/tag/${encodeURIComponent(tag)}`),
    [],
  );

  // Create a fresh scratch page from the Wiki index. The name is a local
  // date+time stamp (`YYYYMMDD-HHMMSS`) — short, time-sortable, and unique enough
  // for quick memos. Creation is Obsidian-style lazy: this only navigates to the
  // (not-yet-existing) page; the empty editor opens and the first edit writes the
  // file, after which it shows up in the index.
  const newWikiPage = useCallback(() => {
    const d = new Date();
    const p = (n: number) => `${n}`.padStart(2, "0");
    const name = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    navigate(`#/wiki/${encodeURIComponent(name)}`);
  }, []);

  // Delete a page from the Wiki index (optimistic: drop the row, then unlink the
  // file). References elsewhere are left dangling (Obsidian-style), matching
  // `removeWiki`. Re-list on failure so a failed delete reappears.
  const deleteWikiFromList = useCallback(
    (name: string) => {
      setWikiList((prev) => prev.filter((r) => r.name !== name));
      store
        .removeWiki(name)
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

  // Once the board is showing (not loading, not on a detail page), honor a
  // pending quick-capture focus request from the global hotkey by focusing the
  // composer (SPEC §6.3 / §5.10).
  useEffect(() => {
    if (!pendingCapture || loading || detailId) return;
    composerRef.current?.focus();
    setPendingCapture(false);
  }, [pendingCapture, loading, detailId]);

  // The ⌘↩ "focus the composer" shortcut: once the Sub pane is expanded (a
  // collapsed pane keeps its composer inert/hidden), land the cursor in whichever
  // composer the current view mounts — the activity log's or a page's comment
  // composer (both carry `data-shortcut-composer`).
  useEffect(() => {
    if (!pendingComposerFocus || subPaneCollapsed) return;
    document
      .querySelector<HTMLElement>(
        '[data-shortcut-composer] [contenteditable="true"]',
      )
      ?.focus();
    setPendingComposerFocus(false);
  }, [pendingComposerFocus, subPaneCollapsed]);

  // Workday + restore flows (App-owned: they touch the archived index + UI
  // choreography alongside the data layer's `refresh`). -----------------------
  // Restore an archived item from the file tree back onto the board (lands on
  // Someday, §6.2). The store removes its `archived.md` row and pushes it into
  // `items`; we drop its index row locally and refresh the board + timeline. If
  // we were viewing its (read-only) detail, leave the detail route — it's now an
  // active item. Archiving is end-of-day only (no per-item archive, §6).
  const restoreItem = useCallback(
    (id: string) => {
      setArchivedRefs((prev) => prev.filter((r) => r.id !== id));
      store
        .restore(id)
        .then(() => {
          if (detailId === id) navigate("#/");
          return refresh();
        })
        .catch((err) => {
          console.error("Todaily: restore failed", err);
          notify("Restore failed.", "error");
          void refreshArchived();
        });
    },
    [detailId, refresh, notify, refreshArchived, setArchivedRefs],
  );

  // Manual end-of-day (SPEC §3.7 / §5.10 / §5.1, PLAN-FILE-STORAGE Phase 5): one
  // call mirrors today's items to per-item files, exports the day's notes +
  // curated events to the daily Markdown file, archives all done items into the
  // file tree, and clears the day's logs + events. Main also broadcasts
  // store-changed (which re-syncs); the refresh here also covers no-filesystem
  // modes where the streams are cleared but nothing is written (summary null).
  const endOfDay = useCallback(() => {
    // Land the user in a clean wrap-up state: jump to the Daily notes view, drop
    // out of focus mode (reveal the Sub pane), and force the Timeline pane to
    // a usable height — so the post-EOD greeting / undo and a fresh day's log are
    // right there to act on. Done up front so the transition feels immediate.
    setSettingsOpen(false);
    navigate("#/");
    setMode("notes");
    setSubPaneCollapsed(false); // persists through the hook
    subPaneResize.setSize(Math.round(window.innerHeight * 0.4));

    store
      .endOfDay()
      .then((summary) => {
        if (summary) {
          notify(
            `Exported the day's log; archived ${summary.archivedCount} item(s).`,
          );
        }
        // Remember the worked time for the post-EOD greeting; `refresh` re-pulls
        // the session (its `canUndoEndOfDay` drives the undo affordance, and
        // survives a re-sync). Archived items are not part of undo, so they stay.
        setLastWorkedMinutes(summary?.workedMinutes ?? null);
        void refreshArchived();
        return refresh();
      })
      .catch((err) => {
        console.error("Todaily: end-of-day failed", err);
        notify("End of day failed.", "error");
      });
  }, [
    refresh,
    refreshArchived,
    notify,
    subPaneResize.setSize,
    setSubPaneCollapsed,
  ]);

  // Undo the most recent end-of-day (SPEC §5.10): main restores the day's
  // streams (logs / meetings / notes) from its session-only snapshot and
  // broadcasts store-changed; the refresh here re-syncs them. Archived items are
  // left archived (by design). Resolves to `false` when there is nothing to undo.
  // Confirm first — it's a recovery action whose effect isn't obvious from the
  // rail icon (matches the window.confirm pattern used for deletes).
  const undoEndOfDay = useCallback(() => {
    if (
      !window.confirm(
        "Undo end of day?\n\nThis restores today's activity log, meetings, and daily notes. Archived items stay archived.",
      )
    )
      return;
    store
      .undoEndOfDay()
      .then((restored) => {
        setLastWorkedMinutes(null);
        if (restored) {
          notify("Restored the day's log.");
          return refresh(); // re-pulls the session (canUndoEndOfDay → false)
        }
        notify("Nothing to undo.");
        return refresh();
      })
      .catch((err) => {
        console.error("Todaily: undo end-of-day failed", err);
        notify("Undo failed.", "error");
      });
  }, [refresh, notify]);

  // Start a fresh working-day session (PLAN-WORKDAY §6.2). If today's daily log
  // already exists, confirm first — a new session would overwrite it at the next
  // EOD. `refresh` re-pulls the session so the greeting updates.
  const startDay = useCallback(async () => {
    if (await store.dailyLogExists()) {
      if (
        !window.confirm(
          "A daily log for today already exists.\n\nStarting a new day will overwrite it at the next end of day. Continue?",
        )
      )
        return;
    }
    await store.startDay();
    setLastWorkedMinutes(null);
    await refresh();
  }, [refresh]);

  // Settings (PLAN-FILE-STORAGE Phase 5.1): the gear opens the settings modal.
  const openSettings = useCallback(() => setSettingsOpen(true), []);

  // Pick the vault folder from the settings page. The change takes effect on the
  // next launch (the main process binds the vault at boot), so the toast says
  // so. A no-op in modes without a filesystem.
  const changeVault = useCallback(() => {
    store
      .setVaultRoot()
      .then((next) => {
        setSettings(next);
        if (next.vaultRoot) {
          notify(`Vault folder set to ${next.vaultRoot} (restart to apply).`);
        }
      })
      .catch((err) => {
        console.error("Todaily: set vault root failed", err);
        notify("Could not change the vault folder.", "error");
      });
  }, [notify, setSettings]);

  // Persist a renderer-owned settings patch (e.g. the Enter key assignment).
  // Unlike the vault root this applies immediately, so we just store the merged
  // result back into local state.
  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      store
        .updateSettings(patch)
        .then(setSettings)
        .catch((err) => {
          console.error("Todaily: update settings failed", err);
          notify("Could not save the setting.", "error");
        });
    },
    [notify, setSettings],
  );

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openDetail = useCallback((id: string) => navigate(`#/item/${id}`), []);
  const openMeeting = useCallback(
    (id: string) => navigate(`#/meeting/${id}`),
    [],
  );
  const backToBoard = useCallback(() => navigate("#/"), []);

  // Selecting a main-column mode from the Rail always lands on that mode's main
  // view: leave any overlaying page (item / wiki / meeting detail) by returning
  // to the board route and close Settings, so the click has a visible result.
  // While such an overlay is up the Rail shows no mode as selected (see
  // `railMode`) — the "shadow" no-mode state — and Back returns to this `mode`.
  const selectMode = useCallback((m: MainMode) => {
    setSettingsOpen(false);
    navigate("#/");
    setMode(m);
  }, []);

  // The Rail's mode click. Re-clicking the already-active Todo button toggles the
  // board pane (the same action as ⌘⇧T) rather than being a no-op; every other
  // case just selects the mode.
  const onRailMode = useCallback(
    (m: MainMode) => {
      if (m === "todo" && railMode === "todo") {
        setBoardCollapsed((c) => !c);
        return;
      }
      selectMode(m);
    },
    [selectMode, railMode],
  );

  // Keyboard shortcuts (Layer 1 — modifier-based). The registry in
  // `lib/shortcuts.ts` maps keys to action ids; this dispatcher maps ids to the
  // existing handlers. Board actions first land on the Todo board (`selectMode`
  // leaves any overlay and closes Settings) so the key has a visible result.
  const focusComposer = useCallback(() => {
    // Mirror the hotkey path: reveal the Sub pane, then focus once it renders.
    setSubPaneCollapsed(false);
    setPendingComposerFocus(true);
  }, [setSubPaneCollapsed]);

  const newMeeting = useCallback(() => {
    setMeetingsVisible(true); // persists through the hook
    setMeetingRegisterSignal((s) => s + 1);
  }, [setMeetingsVisible]);

  // ⌘[ / ⌘] step through the board's four planning views in order: the three
  // horizons plus the all-horizons board as the last position (⌘0 jumps there
  // directly). Wraps around. The current position is the horizon, or the
  // all-board when the horizon view is up.
  const cycleHorizon = useCallback(
    (dir: 1 | -1) => {
      const horizons: Horizon[] = ["today", "week", "someday"];
      // 0..2 → horizons, 3 → all-horizons board.
      const at =
        view === "horizon" ? 3 : Math.max(0, horizons.indexOf(horizon));
      const next = (at + dir + 4) % 4;
      selectMode("todo");
      if (next === 3) changeView("horizon");
      else selectHorizon(horizons[next]);
    },
    [selectMode, selectHorizon, changeView, view, horizon],
  );

  // Route-aware comment removers for the keyboard Comments region: reuse the
  // existing per-surface remove paths so App stays the only mutation owner.
  // Built fresh each render (cheap; the keyboard hook mirrors them into refs).
  const removeActiveComment = (commentId: string) => {
    if (detailId && detailItem) removeComment(detailItem.id, commentId);
    else if (meetingId && meetingItem)
      removeMeetingComment(meetingItem.id, commentId);
    else if (wikiName && wikiPage)
      persistWiki({
        ...wikiPage,
        comments: wikiPage.comments.filter((c) => c.id !== commentId),
      });
  };
  const removeActiveCommentReply = (commentId: string, replyId: string) => {
    if (detailId && detailItem)
      removeCommentReply(detailItem.id, commentId, replyId);
    else if (meetingId && meetingItem)
      removeMeetingCommentReply(meetingItem.id, commentId, replyId);
    else if (wikiName && wikiPage)
      persistWiki({
        ...wikiPage,
        comments: withReplyRemoved(wikiPage.comments, commentId, replyId),
      });
  };

  // The full keyboard-navigation state machine (region / cursor state, the
  // Layer-1 + Layer-2 dispatchers, pane cycling / crossing, and every cursor
  // re-resolve / scroll / focus-tracking / route-settle effect) lives in this
  // hook. App passes the live derived orders, the data-hook mirrors, the route /
  // layout flags, and the action callbacks it owns (App stays the sole mutation
  // owner — the hook only calls the passed-in mutators).
  const {
    region,
    activeRegion,
    cursorRegion,
    timelineCursorId,
    meetingCursorId,
    commentCursorId,
    commentEditingId,
    setCommentEditingId,
    editingLogId,
    setEditingLogId,
    menuSignal,
    cursorToBoard,
    composerArrowUp,
    composerFocused,
  } = useKeyboardNavigation({
    boardOrder,
    boardCursorOrder,
    kanbanGridIds,
    visibleTimeline,
    timelineOrder,
    meetingOrder,
    commentOrder,
    activeComments,
    itemsRef,
    meetingsRef,
    cursorId,
    setCursorId,
    railMode,
    view,
    archived,
    boardCollapsed,
    subPaneCollapsed,
    meetingsVisible,
    settingsOpen,
    showHelp,
    overlayRoute: !!(
      detailId ||
      wikiName ||
      meetingId ||
      tagName ||
      settingsOpen
    ),
    commentSurface: !!(
      (detailId && detailItem) ||
      (meetingId && meetingItem) ||
      wikiName
    ),
    commentsReadOnly: !!(
      detailId &&
      detailItem &&
      detailItem.horizon === "archived"
    ),
    detailId,
    meetingId,
    wikiName,
    tagName,
    removeActiveComment,
    removeActiveCommentReply,
    changeStatus,
    moveCard,
    toggleDone,
    toggleStar,
    openDetail,
    deleteItem,
    toggleExpand,
    removeNote,
    removeNoteReply,
    openMeeting,
    toggleMeetingDone,
    deleteMeeting,
    selectMode,
    changeView,
    cycleHorizon,
    toggleBottom,
    toggleMeetings,
    focusComposer,
    quickAdd,
    newMeeting,
    newWikiPage,
    openSettings,
    endOfDay,
    backToBoard,
    setEditingItemId,
    setShowHelp,
    setSettingsOpen,
    setBoardCollapsed,
    setArchived,
    setFilters,
    lastBoardView,
  });

  // The working-day greeting (PLAN-WORKDAY §6), shown in the empty activity log
  // only in the morning (no session yet) or just after EOD (undo still offered).
  // When a session is running with no activity yet, leave it undefined so the
  // plain "No activity yet." shows instead.
  const dayGreeting =
    session.startedAt == null || session.canUndoEndOfDay ? (
      <DayGreeting
        session={session}
        workedMinutes={lastWorkedMinutes}
        onStartDay={startDay}
        onUndo={undoEndOfDay}
      />
    ) : undefined;

  // A fixed transient notification shown in the Main pane regardless of which
  // state it's in, so a rollback or end-of-day message surfaces wherever the
  // user is.
  const toastEl = toast ? (
    <div
      className={[
        "fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-lg",
        toast.tone === "error"
          ? "bg-red-600 text-white"
          : "bg-slate-800 text-white",
      ].join(" ")}
    >
      {toast.text}
    </div>
  ) : null;

  // The board body (List / Kanban / Horizon / Archived), hosted inside the
  // floating overlay (SPEC §5.10). Built every render but only mounted when the
  // board+log composite is shown (not loading, not on a detail page).
  const boardBody =
    !archived && items.length === 0 ? (
      // Empty store (a fresh `ipc` install starts with no items) — SPEC §8.
      <div className="grid place-items-center py-16 text-slate-400">
        <p className="text-sm">No tasks yet.</p>
      </div>
    ) : archived ? (
      <ArchivedView
        refs={archivedRefs}
        onOpen={openDetail}
        onRestore={restoreItem}
      />
    ) : view === "list" ? (
      <ListView
        nodes={boardNodes}
        expanded={expanded}
        subStats={subStats}
        subItems={subItems}
        onToggleExpand={toggleExpand}
        onOpen={openDetail}
        onRename={renameItem}
        onToggleDone={toggleDone}
        onChangeStatus={changeStatus}
        onChangeHorizon={changeHorizon}
        onChangeSize={changeSize}
        onToggleStar={toggleStar}
        onDelete={deleteItem}
        onAddSubitem={quickAddSubitem}
        onReorder={reorder}
        editingItemId={editingItemId}
        onEditingItemDone={() => setEditingItemId(null)}
        // Only the active region shows its cursor ring (PLAN-KEYBOARD feedback):
        // an inactive (or Esc-blurred) pane keeps its remembered cursor in App
        // state but draws no ring, so it's always clear which pane the keys act on.
        cursorId={cursorRegion === "board" ? cursorId : null}
        onCursorTo={cursorToBoard}
        menuSignal={menuSignal}
      />
    ) : view === "kanban" ? (
      <KanbanView
        items={boardItems}
        parentById={parentById}
        subStats={subStats}
        subItems={subItems}
        onOpen={openDetail}
        onChangeStatus={changeStatus}
        onChangeSize={changeSize}
        onToggleStar={toggleStar}
        onMoveCard={moveCard}
        cursorId={cursorRegion === "board" ? cursorId : null}
        onCursorTo={cursorToBoard}
      />
    ) : (
      <HorizonView
        items={boardItems}
        parentById={parentById}
        subStats={subStats}
        subItems={subItems}
        onOpen={openDetail}
        onChangeStatus={changeStatus}
        onChangeSize={changeSize}
        onToggleStar={toggleStar}
        onToggleDone={toggleDone}
        onMoveHorizon={moveHorizon}
      />
    );

  // The macOS titlebar's content tracks the active route (mirroring the main
  // column's precedence below): the back-navigable sub-pages (detail / wiki /
  // meeting) surface their "← Back │ <section>" header here — the in-pane header
  // is dropped on mac — while the board / notes modes and the modal-style
  // Settings overlay (which keeps its own X) show a plain section label.
  const titleBarHeader: { label: string; onBack?: () => void } = settingsOpen
    ? { label: "Settings" }
    : detailId && detailItem
      ? { label: "Todo", onBack: backToBoard }
      : wikiName
        ? { label: "Wiki", onBack: backToBoard }
        : meetingId
          ? { label: "Meeting notes", onBack: backToBoard }
          : tagName
            ? { label: "Tag", onBack: backToBoard }
            : {
                label:
                  mode === "todo"
                    ? "Todo"
                    : mode === "notes"
                      ? "Daily notes"
                      : mode === "tags"
                        ? "Tags"
                        : "Wiki",
              };

  // The context hint bar (PLAN-KEYBOARD §5.2): on by default, toggled in
  // Settings (persisted). Its keys track the focused, on-screen cursor region —
  // `null` (globals only) when no cursor pane is up: Settings, a full-page route
  // (board/timeline gone, but the Meeting pane persists), the all-horizons
  // board (not cursor-navigable), or a collapsed pane.
  const hintBarVisible = settings?.hintBar ?? true;
  const hintRegion: HintRegion | null = settingsOpen
    ? null
    : region === "meeting" && meetingsVisible
      ? "meeting"
      : region === "comments" &&
          (detailId || meetingId || wikiName) &&
          !subPaneCollapsed
        ? "comments"
        : detailId || wikiName || meetingId || tagName
          ? null
          : region === "board" && !boardCollapsed && !archived
            ? view === "kanban"
              ? "board-kanban"
              : view === "list"
                ? "board-list"
                : null
            : region === "timeline" && !subPaneCollapsed
              ? "timeline"
              : null;

  // Persistent two-column shell (SPEC §5.10): the icon rail is always present
  // (loading, detail, and board states alike); only the Main pane swaps. The
  // board+log composite stacks the TODO board pane over the activity log
  // in-flow (a maximized lens takes the whole column and hides the log); the
  // composer, hosted by TimelinePane, stays exposed in every state (the global
  // hotkey focuses it via `composerRef`).
  return (
    <div className="flex h-screen flex-col bg-white text-slate-800">
      {/* macOS only: a primary-colored unified titlebar painted by the renderer
          (the native one is hidden — see TitleBar / electron main). It hosts the
          active route's header (the in-pane header is dropped on mac) — a plain
          section label for the board / notes modes, "← Back │ <section>" for
          sub-pages (see `titleBarHeader`). */}
      {isMac && (
        <TitleBar
          label={titleBarHeader.label}
          onBack={titleBarHeader.onBack}
          meetingsVisible={meetingsVisible}
          onToggleMeetings={toggleMeetings}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <Rail
          onEndOfDay={endOfDay}
          onSettings={openSettings}
          mode={railMode}
          onMode={onRailMode}
          notesIndicator={dailyNotes.trim().length > 0}
          onNewWiki={newWikiPage}
          focusMode={subPaneCollapsed}
          onToggleFocus={toggleBottom}
        />
        {settingsOpen ? (
          // Full-screen settings (Phase 5.1): spans everything right of the rail
          // — the Main pane AND the Meeting pane — reading as an overlay that
          // opened. Dismissed by its own X button (in its content) or Escape, not
          // a titlebar back link. The gear always wins over the other routes.
          <div className="flex min-h-0 flex-1 flex-col">
            <SettingsScreen
              settings={settings}
              loading={settingsLoading}
              onClose={() => setSettingsOpen(false)}
              onChangeVault={changeVault}
              onUpdateSettings={updateSettings}
            />
          </div>
        ) : (
          <>
            <main
              data-pane="main"
              // The Main pane has no header of its own, so the focused-pane cue
              // is a line along its top edge — shown only while the Main pane (the
              // Todo `board` or an overlay route's `main`) is the active region
              // and not blurred (transparent otherwise so the height never shifts).
              className={`relative flex min-w-0 flex-1 flex-col border-t-2 transition-colors ${
                activeRegion === "board" || activeRegion === "main"
                  ? "border-primary-400"
                  : "border-transparent"
              }`}
            >
              {loading ? (
                // Initial load (SPEC §8) — the `ipc` store starts empty and
                // round-trips to main, so show a spinner until list() resolves.
                <div className="grid h-full place-items-center text-slate-400">
                  <span className="text-sm">Loading…</span>
                </div>
              ) : detailId && detailItem ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <DetailPage
                    item={detailItem}
                    parent={detailParent}
                    subItems={items.filter((x) => x.parentId === detailItem.id)}
                    onAddSubitem={addSubitem}
                    onPromote={promoteItem}
                    onBack={backToBoard}
                    onOpen={openDetail}
                    onChangeStatus={changeStatus}
                    onChangeHorizon={changeHorizon}
                    onChangeSize={changeSize}
                    onToggleStar={toggleStar}
                    onRename={renameItem}
                    onToggleDone={toggleDone}
                    onDelete={deleteItem}
                    onAddTag={addTag}
                    onRemoveTag={removeTag}
                    onChangeDescription={changeDescription}
                    onChangeNotes={changeNotes}
                    commentOps={{
                      onAddComment: (body) => addComment(detailItem.id, body),
                      onRemoveComment: (cid) =>
                        removeComment(detailItem.id, cid),
                      onEditComment: (cid, body) =>
                        editComment(detailItem.id, cid, body),
                      onAddCommentReply: (cid, body) =>
                        addCommentReply(detailItem.id, cid, body),
                      onEditCommentReply: (cid, rid, body) =>
                        editCommentReply(detailItem.id, cid, rid, body),
                      onRemoveCommentReply: (cid, rid) =>
                        removeCommentReply(detailItem.id, cid, rid),
                    }}
                    commentCursorId={
                      cursorRegion === "comments" ? commentCursorId : null
                    }
                    commentEditingId={commentEditingId}
                    onCommentEditingDone={() => setCommentEditingId(null)}
                    commentsActive={activeRegion === "comments"}
                    onComposerArrowUp={composerArrowUp}
                    onComposerFocus={composerFocused}
                    onRestore={restoreItem}
                    readOnly={detailItem.horizon === "archived"}
                    subPaneHeight={subPaneResize.size}
                    onResizeSubPane={subPaneResize.onPointerDown}
                    subPaneCollapsed={subPaneCollapsed}
                    onToggleBottom={toggleBottom}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                  />
                </div>
              ) : wikiName ? (
                (() => {
                  // The page to edit from: the loaded one, or a fresh empty page that
                  // the first edit will create (Obsidian-style). Each callback builds
                  // the next full page off this base; comment ids/timestamps are minted
                  // client-side like item/meeting comments.
                  const base: WikiPageModel = wikiPage ?? {
                    name: wikiName,
                    body: "",
                    tags: [],
                    comments: [],
                  };
                  return (
                    <div className="flex min-h-0 flex-1 flex-col">
                      <WikiPage
                        name={wikiName}
                        page={wikiPage}
                        loading={wikiLoading}
                        onBack={backToBoard}
                        onRename={(newName) =>
                          renameWiki(wikiName, wikiPage, newName)
                        }
                        onDelete={() => removeWiki(wikiName)}
                        onChangeBody={(body) => persistWiki({ ...base, body })}
                        onAddTag={(tag) => {
                          if (!base.tags.includes(tag))
                            persistWiki({ ...base, tags: [...base.tags, tag] });
                        }}
                        onRemoveTag={(tag) =>
                          persistWiki({
                            ...base,
                            tags: base.tags.filter((t) => t !== tag),
                          })
                        }
                        commentOps={{
                          onAddComment: (body) =>
                            persistWiki({
                              ...base,
                              comments: [
                                ...base.comments,
                                {
                                  id: newString(),
                                  body,
                                  createdAt: new Date().toISOString(),
                                },
                              ],
                            }),
                          onRemoveComment: (commentId) =>
                            persistWiki({
                              ...base,
                              comments: base.comments.filter(
                                (c) => c.id !== commentId,
                              ),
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
                              comments: withReplyAppended(
                                base.comments,
                                commentId,
                                {
                                  id: newString(),
                                  body,
                                  createdAt: new Date().toISOString(),
                                },
                              ),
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
                              comments: withReplyRemoved(
                                base.comments,
                                commentId,
                                replyId,
                              ),
                            }),
                        }}
                        commentCursorId={
                          cursorRegion === "comments" ? commentCursorId : null
                        }
                        commentEditingId={commentEditingId}
                        onCommentEditingDone={() => setCommentEditingId(null)}
                        commentsActive={activeRegion === "comments"}
                        onComposerArrowUp={composerArrowUp}
                        onComposerFocus={composerFocused}
                        subPaneHeight={subPaneResize.size}
                        onResizeSubPane={subPaneResize.onPointerDown}
                        subPaneCollapsed={subPaneCollapsed}
                        onToggleBottom={toggleBottom}
                        meetingsVisible={meetingsVisible}
                        onToggleMeetings={toggleMeetings}
                      />
                    </div>
                  );
                })()
              ) : meetingId ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <MeetingPage
                    meeting={meetingItem}
                    onBack={backToBoard}
                    onChangeNotes={changeMeetingNotes}
                    onAddTag={addMeetingTag}
                    onRemoveTag={removeMeetingTag}
                    commentOps={{
                      onAddComment: (body) =>
                        meetingItem && addMeetingComment(meetingItem.id, body),
                      onRemoveComment: (cid) =>
                        meetingItem &&
                        removeMeetingComment(meetingItem.id, cid),
                      onEditComment: (cid, body) =>
                        meetingItem &&
                        editMeetingComment(meetingItem.id, cid, body),
                      onAddCommentReply: (cid, body) =>
                        meetingItem &&
                        addMeetingCommentReply(meetingItem.id, cid, body),
                      onEditCommentReply: (cid, rid, body) =>
                        meetingItem &&
                        editMeetingCommentReply(meetingItem.id, cid, rid, body),
                      onRemoveCommentReply: (cid, rid) =>
                        meetingItem &&
                        removeMeetingCommentReply(meetingItem.id, cid, rid),
                    }}
                    commentCursorId={
                      cursorRegion === "comments" ? commentCursorId : null
                    }
                    commentEditingId={commentEditingId}
                    onCommentEditingDone={() => setCommentEditingId(null)}
                    commentsActive={activeRegion === "comments"}
                    onComposerArrowUp={composerArrowUp}
                    onComposerFocus={composerFocused}
                    subPaneHeight={subPaneResize.size}
                    onResizeSubPane={subPaneResize.onPointerDown}
                    subPaneCollapsed={subPaneCollapsed}
                    onToggleBottom={toggleBottom}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                  />
                </div>
              ) : tagName ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <TagSearchPage
                    tag={tagName}
                    result={tagResult}
                    loading={tagLoading}
                    onBack={backToBoard}
                    onOpenItem={openDetail}
                    onOpenWiki={openWiki}
                    onOpenMeeting={openMeeting}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                  />
                </div>
              ) : mode === "wiki" ? (
                // Wiki mode (SPEC §6.7): the standalone Wiki index takes over the
                // whole column (a peer of the Todo / Daily-notes views, picked from
                // the Rail toggle). Unlike those, it hosts no composer — it is a
                // navigation surface; opening a row routes to its `#/wiki/:name`
                // page. Switch back via the Rail's Todo / Notes toggle.
                <div className="flex min-h-0 flex-1 flex-col">
                  <WikiListPage
                    pages={wikiList}
                    loading={wikiListLoading}
                    onOpen={openWiki}
                    onNew={newWikiPage}
                    onDelete={deleteWikiFromList}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                  />
                </div>
              ) : mode === "tags" ? (
                // Tags mode (SPEC §6.8): the cross-cutting tag index takes over
                // the column (a peer of Todo / Notes / Wiki, picked from the
                // Rail). Like Wiki it hosts no composer; opening a row routes to
                // that tag's `#/tag/:name` search page.
                <div className="flex min-h-0 flex-1 flex-col">
                  <TagsIndexPage
                    tags={tagList}
                    loading={tagListLoading}
                    onOpen={openTag}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                  />
                </div>
              ) : mode === "notes" ? (
                // Notes mode (PLAN-DAILY-NOTES Phase 4): the daily-notes document takes
                // over the whole column as a full-page view (like Meeting notes),
                // rather than floating over the log. The activity log + composer are
                // pinned at the bottom (like MeetingPage's Comments pane); switch back
                // via the Rail's Todo toggle.
                <div className="flex min-h-0 flex-1 flex-col">
                  <DailyNotesPage
                    ref={composerRef}
                    value={dailyNotes}
                    onChange={saveDailyNotes}
                    timeline={visibleTimeline}
                    showSystemMessages={showSystemMessages}
                    onToggleSystemMessages={toggleSystemMessages}
                    onOpenItem={openDetail}
                    onOpenMeeting={openMeeting}
                    onOpenWiki={openWiki}
                    onSend={onSend}
                    onEditLog={editNote}
                    onRemoveLog={removeNote}
                    onAddReply={addNoteReply}
                    onEditReply={editNoteReply}
                    onRemoveReply={removeNoteReply}
                    emptyState={dayGreeting}
                    enterToSend={enterToSend}
                    subPaneHeight={subPaneResize.size}
                    onResizeSubPane={subPaneResize.onPointerDown}
                    subPaneCollapsed={subPaneCollapsed}
                    onToggleActivity={toggleBottom}
                    meetingsVisible={meetingsVisible}
                    onToggleMeetings={toggleMeetings}
                    logCursorId={
                      cursorRegion === "timeline" ? timelineCursorId : null
                    }
                    logActive={activeRegion === "timeline"}
                    editingLogId={editingLogId}
                    onEditingLogDone={() => setEditingLogId(null)}
                    onComposerArrowUp={composerArrowUp}
                    onComposerFocus={composerFocused}
                  />
                </div>
              ) : (
                <TimelinePane
                  ref={composerRef}
                  // Switching to the Todo view lands the cursor in the composer
                  // (the capture surface) ready to type.
                  autoFocusComposer
                  timeline={visibleTimeline}
                  showSystemMessages={showSystemMessages}
                  onToggleSystemMessages={toggleSystemMessages}
                  onOpenItem={openDetail}
                  onOpenMeeting={openMeeting}
                  onOpenWiki={openWiki}
                  onSend={onSend}
                  onAddTodo={onAddTodo}
                  onEditLog={editNote}
                  onRemoveLog={removeNote}
                  onAddReply={addNoteReply}
                  onEditReply={editNoteReply}
                  onRemoveReply={removeNoteReply}
                  emptyState={dayGreeting}
                  enterToSend={enterToSend}
                  collapsed={subPaneCollapsed}
                  onToggleCollapsed={toggleBottom}
                  boardMaximized={
                    (view !== "list" || archived) && !boardCollapsed
                  }
                  // The log is the fixed-height Sub pane below the flex-1
                  // board; its boundary + height are the shared Sub pane ones
                  // (unified with the doc/notes Comments panes). When the board is
                  // collapsed to its handle there's no filler above, so the log
                  // fills the column instead (`fill`).
                  subPaneHeight={subPaneResize.size}
                  onResizeSubPane={subPaneResize.onPointerDown}
                  fill={boardCollapsed}
                  cursorId={
                    cursorRegion === "timeline" ? timelineCursorId : null
                  }
                  active={activeRegion === "timeline"}
                  editingLogId={editingLogId}
                  onEditingLogDone={() => setEditingLogId(null)}
                  onComposerArrowUp={composerArrowUp}
                  onComposerFocus={composerFocused}
                  board={
                    <BoardPane
                      horizon={horizon}
                      onHorizon={selectHorizon}
                      horizonStatus={horizonStatus}
                      view={view}
                      onView={changeView}
                      showHorizonSubtasks={showHorizonSubtasks}
                      onToggleHorizonSubtasks={() =>
                        setShowHorizonSubtasks((s) => !s)
                      }
                      filters={filters}
                      onFilters={setFilters}
                      archived={archived}
                      onToggleArchived={() => setArchived((a) => !a)}
                      collapsed={boardCollapsed}
                      onToggleCollapsed={() => setBoardCollapsed((c) => !c)}
                      summary={boardSummary}
                      meetingsVisible={meetingsVisible}
                      onToggleMeetings={toggleMeetings}
                      onQuickAdd={quickAdd}
                      quickAdding={editingItemId !== null}
                    >
                      {boardBody}
                    </BoardPane>
                  }
                />
              )}
            </main>
            {/* Right pane: the day-scoped Meetings list, toggled from the Rail.
                The ResizeHandle is absolutely positioned, centered on the
                MeetingPane's left border so it doesn't add extra whitespace.
                Double-clicking the handle collapses the pane; when collapsed a
                thin strip stays pinned to the window's right edge so a second
                double-click reopens it. */}
            {meetingsVisible ? (
              <div className="relative flex shrink-0">
                <ResizeHandle
                  axis="x"
                  onPointerDown={meetingsResize.onPointerDown}
                  onDoubleClick={toggleMeetings}
                  className="absolute inset-y-0 -left-0.5 z-30"
                />
                <MeetingPane
                  meetings={meetings}
                  onOpen={openMeeting}
                  onAddMeetings={addMeetingsList}
                  onToggleDone={toggleMeetingDone}
                  onRename={renameMeeting}
                  onDelete={deleteMeeting}
                  width={meetingsResize.size}
                  openRegisterSignal={meetingRegisterSignal}
                  cursorId={cursorRegion === "meeting" ? meetingCursorId : null}
                  active={activeRegion === "meeting"}
                />
              </div>
            ) : (
              <ResizeHandle axis="x" onDoubleClick={toggleMeetings} />
            )}
          </>
        )}
      </div>
      {/* Context hint bar (§5.2): a thin footer of the focused pane's pressable
          keys, spanning the full width below the rail + main + meetings. */}
      {hintBarVisible && <HintBar region={hintRegion} />}
      {/* Keyboard-shortcut cheat sheet (⌘?), a `fixed` overlay above everything. */}
      {showHelp && <ShortcutHelp onClose={() => setShowHelp(false)} />}
      {/* Transient toast — `fixed`, so it renders at the root regardless of the
          active route (incl. settings, which spans the main + Meetings area). */}
      {toastEl}
    </div>
  );
}

export default App;
