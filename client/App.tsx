import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./index.css";
import { ArchivedView } from "./components/ArchivedView";
import { BoardPane } from "./components/BoardPane";
import { ColdView } from "./components/ColdView";
import { CommandPalette } from "./components/CommandPalette";
import {
  type CommentPaneProps,
  CommentsRegion,
} from "./components/CommentsRegion";
import type { ComposerHandle } from "./components/Composer";
import { DailyNotesPage } from "./components/DailyNotesPage";
import { DailyTaskPage } from "./components/DailyTaskPage";
import { DailyTaskPane } from "./components/DailyTaskPane";
import { DayGreeting } from "./components/DayGreeting";
import { DetailPage } from "./components/DetailPage";
import { HintBar } from "./components/HintBar";
import { HorizonView } from "./components/HorizonView";
import { KanbanView } from "./components/KanbanView";
import { ListView } from "./components/ListView";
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
import { useConfirm } from "./contexts/ConfirmContext";
import { DayAnchorProvider } from "./contexts/DayAnchorContext";
import { PaneLayoutProvider } from "./contexts/PaneLayoutContext";
import { ReplySendKeyProvider } from "./contexts/ReplySendKeyContext";
import { SpellCheckProvider } from "./contexts/SpellCheckContext";
import { type Filters, parentCandidates } from "./domain/selectors";
import type {
  Horizon,
  ItemOps,
  MainMode,
  NoteOps,
  Status,
  View,
} from "./domain/types";
import { localDayKey } from "./domain/util";
import { useBoardDerivations } from "./hooks/useBoardDerivations";
import { useCommands } from "./hooks/useCommands";
import { useKeyboardNavigation } from "./hooks/useKeyboardNavigation";
import { useLazyRouteData } from "./hooks/useLazyRouteData";
import {
  goBack,
  goForward,
  hashForMode,
  navigate,
  useRoute,
} from "./hooks/useRoute";
import { useToast } from "./hooks/useToast";
import { useTodaylyData } from "./hooks/useTodaylyData";
import { useWikiPage } from "./hooks/useWikiPage";
import { resolveComposerKeys, resolveReplyKeys } from "./lib/composerKeys";
import { isMac } from "./lib/platform";
import {
  type HintRegion,
  internalCommands,
  isMacPlatform,
} from "./lib/shortcuts";
import { applyTheme } from "./lib/themeRuntime";
import { resolveTheme } from "./lib/themes";
import { useDragResize } from "./lib/useDragResize";
import { usePersistentToggle } from "./lib/usePersistentToggle";
import { store } from "./store";
import type { ExportSummary } from "./store/types";

export function App() {
  // Collapse the TODO board so the activity log gets full height (SPEC#timeline).
  const [boardCollapsed, setBoardCollapsed] = useState(false);
  // Collapse the center Sub pane (the Activity timeline + composer) to just its
  // header bar. ONE shared flag across every route that mounts it — Todo, Notes,
  // and now the Detail / Wiki / DailyTask pages (SPEC#layout), so "hide the
  // Activity pane" is a single preference. Hands the freed space to whatever's
  // above (board / notes / page body); the mirror of `boardCollapsed`. Persisted.
  const [subPaneCollapsed, toggleBottom, setSubPaneCollapsed] =
    usePersistentToggle("todaily.subPaneCollapsed");
  // Collapse the right-column Comments pane to its header bar — its own flag now
  // that Comments sits beside the Daily tasks list, independent of the center
  // Activity pane's `subPaneCollapsed`. Toggled from the Comments header chevron.
  const [commentsCollapsed, toggleComments] = usePersistentToggle(
    "todaily.commentsCollapsed",
  );
  // Whether the timeline shows system "milestone" lines (item / dailyTask / wiki
  // events) alongside the user's notes. A view preference (default on),
  // persisted like the other pane prefs; the toggle lives in the Activity
  // header (TimelinePane). When off, system entries are filtered out of the
  // rendered timeline AND the keyboard-cursor order, so the cursor can't land
  // on a hidden line.
  const [showSystemMessages, toggleSystemMessages] = usePersistentToggle(
    "todaily.showSystemMessages",
    { defaultValue: true, storedTruthy: "not-false" },
  );
  // The same preference for the per-entity Comments pane (item / dailyTask / wiki),
  // kept independent of the timeline flag so each region controls its own view.
  // The toggle lives in the Comments header (CommentsPane). Like the timeline
  // flag, when off the system milestones are filtered out of both the rendered
  // comment thread AND the comment keyboard-cursor order.
  const [showSystemMessagesInComments, toggleSystemMessagesInComments] =
    usePersistentToggle("todaily.showSystemMessagesInComments", {
      defaultValue: true,
      storedTruthy: "not-false",
    });
  // Drag-resizable pane boundaries (persisted to localStorage). The Rail width
  // and Composer height stay fixed by design, so only the DailyTasks-pane width
  // and the Sub pane (comments / activity log) height are adjustable.
  const dailyTasksResize = useDragResize({
    storageKey: "todaily.dailyTasksWidth",
    fallback: 240,
    axis: "x",
    min: 180,
    max: 560,
    sign: -1,
  });
  // The bottom Sub pane shared by every surface: the board-mode
  // activity log AND the document-style pages (Daily notes, Detail, DailyTask,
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
  // The Comments pane now lives in the right column, stacked below the Daily
  // tasks list (SPEC#layout). Its height is a separate boundary from the center
  // Sub pane's — the two never share the screen, but they sit in differently
  // sized columns, so keeping the heights independent avoids a jarring resize
  // when switching between a detail page and the Todo / Notes views. Dragging the
  // boundary up grows the comments pane (sign -1); the pinned Composer keeps its
  // fixed height.
  const commentsResize = useDragResize({
    storageKey: "todaily.commentsHeight",
    fallback: 280,
    axis: "y",
    min: 120,
    max: () => Math.round(window.innerHeight * 0.7),
    sign: -1,
  });
  // Show/hide the right-hand Daily tasks pane (toggled from the Rail), persisted
  // like the pane sizes. Defaults to visible.
  const [dailyTasksVisible, toggleDailyTasks, setDailyTasksVisible] =
    usePersistentToggle("todaily.dailyTasksVisible", {
      defaultValue: true,
      storedTruthy: "not-false",
    });
  // The Main pane's mode (`todo` / `notes` / `wiki` / `tags`) is now derived from
  // the hash (see `useRoute` below) so mode switches sit on the browser history
  // stack: `todo` shows the activity log with the floating TODO board, `notes`
  // swaps the whole column for the full-page daily-notes document, etc. Not
  // persisted; a bare hash (`#/`) is `todo` on launch.
  // The summary the most recent EOD returned (worked time + "what you got done
  // today" stats), for the post-EOD greeting. Set on EOD, cleared on undo /
  // start-day. `null` in no-vault modes (and before any EOD this session).
  const [lastEodSummary, setLastEodSummary] = useState<ExportSummary | null>(
    null,
  );
  // The composer is the single capture surface (SPEC#timeline); the global hotkey
  // focuses it (SPEC#storage). `pendingCapture` defers the focus until the board
  // (and thus the composer) is rendered after the hotkey navigates back from a
  // detail page or the loading state.
  const composerRef = useRef<ComposerHandle>(null);
  const [pendingCapture, setPendingCapture] = useState(false);
  // Keyboard shortcuts (SPEC#persistence.x): `showHelp` drives the ⌘? cheat-sheet overlay;
  // `dailyTaskRegisterSignal` is bumped by ⌘T to pop the Daily-tasks-pane register
  // popover (which owns its own open/close state); `pendingComposerFocus` defers
  // the ⌘↩ "focus the composer" until the Sub pane has expanded and rendered.
  const [showHelp, setShowHelp] = useState(false);
  const [dailyTaskRegisterSignal, setDailyTaskRegisterSignal] = useState(0);
  const [pendingComposerFocus, setPendingComposerFocus] = useState(false);

  // Transient notification (write-failure rollback, end-of-day result). Auto-clears.
  const { toast, notify } = useToast();
  // In-app confirm dialog (replaces window.confirm) for the recovery / overwrite
  // prompts below; the per-row delete confirms live in their own components.
  const confirm = useConfirm();

  // Pull the full dataset (items + timeline) from the store into state — used
  // for the initial load and to re-sync after a main-initiated mutation (SPEC
  // SPEC#storage). The timeline is folded in here so end-of-day / restore broadcasts
  // refresh it too.
  // Respond to the global quick-capture hotkey (SPEC#storage): show the active
  // board (leaving the detail page / Archived view) and flag the composer — the
  // single capture surface (SPEC#timeline) — to be focused once it has rendered.
  // Passed into `useTodaylyData`, which subscribes it alongside the store.
  const focusCapture = useCallback(() => {
    // The composer (the single capture surface) is hosted by the Todo (TimelinePane)
    // and Notes (DailyNotesPage) views but NOT the Wiki / Tags index / a detail
    // overlay, so navigate to the Todo board unless we're already on the Notes
    // document (which also hosts the composer). Then reveal the board and flag the
    // composer to focus.
    navigate(window.location.hash === "#/notes" ? "#/notes" : "#/");
    setArchived(false);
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
  // stays a top-level planning overview unless the user opts in (SPEC#sub-todos).
  const [showHorizonSubtasks, setShowHorizonSubtasks] = useState(false);
  // All-horizons board status filter — show one status across every horizon
  // (e.g. "everything I'm Waiting on"), or all statuses when null. Status is an
  // axis orthogonal to horizon (SPEC#status-and-horizon), so this slices the
  // board rather than selecting a horizon; ignored by the List / Kanban lenses.
  const [horizonStatusFilter, setHorizonStatusFilter] = useState<Status | null>(
    null,
  );
  const [filters, setFilters] = useState<Filters>({
    starredOnly: false,
    hideDone: false,
  });
  // The read-only Archived view is a separate lens, orthogonal to list/kanban.
  // Archived items live in the Markdown file tree, not in `items`;
  // the index rows + an archived item's on-demand DetailPage
  // are loaded by `useLazyRouteData` below.
  const [archived, setArchived] = useState(false);
  // Whether the Cold lens is selected (an active horizon reached by its own icon,
  // SPEC#layout). Like Archived it is a full-screen, restore-only view, not a tab
  // — so it gates the board body, the board-maximized layout, the keyboard board
  // cursor, and the icon's pressed state. Derived (not its own state): selecting
  // Cold just sets `horizon` to "cold" via selectHorizon.
  const coldView = !archived && view !== "horizon" && horizon === "cold";
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // The id of the row in inline-edit mode: set for a
  // freshly created item (quick-add) AND by the `Enter`/`e` keyboard rename, so
  // create-then-edit and key-then-edit share one App-owned path. ItemRow enters
  // edit mode when its id matches; on commit/cancel it calls back to clear this.
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  // The keyboard cursor: the id of the cursored board
  // row (not an index — so it survives list changes; a re-resolve effect below
  // keeps it valid). `null` until the first arrow press or hover lands it.
  // The board keyboard cursor: an id, not an index — so it
  // survives list changes. Stays App-owned (not in `useKeyboardNavigation`) because
  // the day-scoped data hook's `quickAdd`, constructed before the keyboard hook,
  // seeds it; the keyboard hook takes it as a prop. `null` until the first arrow /
  // pointer lands it.
  const [cursorId, setCursorId] = useState<string | null>(null);
  // Settings is a route (`#/settings`) now, so opening / closing it is
  // back/forward-navigable; `settingsOpen` is derived from the hash by `useRoute`
  // and its contents (`settings`) are loaded on demand by `useLazyRouteData`.
  // The gear (and the macOS app-menu "Settings…" item) navigate to it. Defined
  // here so `useTodaylyData` can subscribe it to the app-menu ping.
  const openSettings = useCallback(() => navigate("#/settings"), []);
  // The ⌘K Command palette (SPEC#commands): runs an external script the user
  // keeps in the configured commands directory. Renderer-only state.
  const [paletteOpen, setPaletteOpen] = useState(false);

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
    dailyTaskId,
    tagName,
    settingsOpen,
    mode,
    wikiListVisible,
    tagsIndexVisible,
    railMode,
  } = useRoute();

  // The day-scoped data layer: items / timeline / dailyTasks / daily-notes /
  // session state + the initial load / store-changed re-sync + every optimistic
  // mutator over them. App passes in the wiring (notify, current view/horizon,
  // and the inline-edit / cursor / expanded setters quick-add touches); the
  // workday + restore flows stay in App (they also touch the archived index).
  const {
    items,
    timeline,
    dailyTasks,
    dailyNotes,
    session,
    loading,
    canGoBack,
    canGoForward,
    refresh,
    refreshTimeline,
    itemsRef,
    dailyTasksRef,
    changeStatus,
    changeHorizon,
    promoteItem,
    changeParent,
    changeSize,
    changeDue,
    addTag,
    removeTag,
    changeDescription,
    changeNotes,
    commentOpsForItem,
    toggleStar,
    toggleUrgent,
    toggleImportant,
    toggleDone,
    renameItem,
    deleteItem,
    moveCard,
    moveHorizon,
    reorder,
    reorderSubitems,
    sortDoneToBottom,
    sortStarredToTop,
    sortSubitemsDoneToBottom,
    sortSubitemsStarredToTop,
    addSubitem,
    quickAdd,
    quickAddSubitem,
    editNote,
    removeNote,
    setNoteImportant,
    setNoteReplyImportant,
    addNoteReply,
    editNoteReply,
    removeNoteReply,
    saveDailyNotes,
    addDailyTasksList,
    changeDailyTaskNotes,
    addDailyTaskTag,
    removeDailyTaskTag,
    commentOpsForDailyTask,
    toggleDailyTaskDone,
    toggleDailyTaskStar,
    renameDailyTask,
    deleteDailyTask,
    promoteDailyTask,
    reorderDailyTasks,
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
    openSettings,
  });

  // The slash-command runner (SPEC#commands) — owns the dispatch + run-logging
  // that the command palette drives, talking only to `store` (mirrors the data
  // hooks). Placed after `useTodaylyData` for its `refreshTimeline` /
  // `addDailyTasksList`.
  const { runPaletteCommand } = useCommands({
    refreshTimeline,
    addDailyTasksList,
    setDailyTasksVisible,
    notify,
  });

  // The keyboard dispatcher reads the current record (and snapshots for confirms)
  // via the live `items` / `dailyTasks` mirrors the data layer already maintains for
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
    settingsLoading,
    changeVault,
    updateSettings,
    changeCommandsDir,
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
  // The Composer send/newline key pair (defaults to Enter-sends until the
  // settings load on mount), and the reply editor's pair — an explicit reply-only
  // pair, or the composer's when "match the composer" (the default).
  const composerKeys = resolveComposerKeys(settings);
  const { pair: replyKeys } = resolveReplyKeys(settings, composerKeys);

  // Apply the accent color theme to <html> whenever it loads / changes. main.tsx
  // already painted the cached theme before mount; this reconciles it with the
  // persisted setting (and re-caches it). No-op until settings load.
  useEffect(() => {
    if (!settings) return;
    applyTheme(resolveTheme(settings.theme));
  }, [settings]);

  // Pure render-derived projections over the data + UI state (board item set /
  // row orders / Kanban grid, cursor-validity orders, sub-todo maps, occupancy,
  // summary, and the active route's item / dailyTask / comment list). The keyboard
  // ref mirrors + cursor effects below consume these.
  const {
    boardItems,
    boardNodes,
    boardOrder,
    kanbanGridIds,
    boardCursorOrder,
    visibleTimeline,
    timelineOrder,
    dailyTaskOrder,
    commentOrder,
    subStats,
    subItems,
    horizonStatus,
    parentById,
    boardSummary,
    detailItem,
    dailyTask,
    activeComments,
    detailParent,
  } = useBoardDerivations({
    items,
    filters,
    horizon,
    view,
    showHorizonSubtasks,
    horizonStatusFilter,
    expanded,
    timeline,
    showSystemMessages,
    showSystemMessagesInComments,
    dailyTasks,
    archived,
    archivedRefCount: archivedRefs.length,
    detailId,
    dailyTaskId,
    wikiName,
    archivedDetail,
    wikiPage,
  });

  // The id-taking item-mutation callbacks, bundled so the Task DetailPage takes
  // one `itemOps` prop instead of nine (mirrors the `commentOps` bundle). The
  // sources are stable `useCallback`s from the data hook, so the memo is stable.
  const itemOps = useMemo<ItemOps>(
    () => ({
      onChangeStatus: changeStatus,
      onChangeHorizon: changeHorizon,
      onChangeParent: changeParent,
      onChangeSize: changeSize,
      onChangeDue: changeDue,
      onToggleStar: toggleStar,
      onToggleUrgent: toggleUrgent,
      onToggleImportant: toggleImportant,
      onRename: renameItem,
      onToggleDone: toggleDone,
      onDelete: deleteItem,
      onAddTag: addTag,
      onRemoveTag: removeTag,
    }),
    [
      changeStatus,
      changeHorizon,
      changeParent,
      changeSize,
      changeDue,
      toggleStar,
      toggleUrgent,
      toggleImportant,
      renameItem,
      toggleDone,
      deleteItem,
      addTag,
      removeTag,
    ],
  );
  // The description + notes change callbacks, bundled into one `noteOps` prop.
  const noteOps = useMemo<NoteOps>(
    () => ({
      onChangeDescription: changeDescription,
      onChangeNotes: changeNotes,
    }),
    [changeDescription, changeNotes],
  );

  // Persist a whole Wiki page (SPEC#wiki). Optimistic like `patch`: apply the
  // next page locally, write it through the store (which owns the file), then
  // reconcile with the authoritative page it returns. The Wiki view edits body /
  // tags / comments through the derived callbacks below, each of which builds the
  // next full page (the store has no in-memory page state to read-modify-write).
  // Wiki-page mutations (SPEC#wiki) live in their own hook so App stays the
  // mutation owner that talks only to the store. It owns the optimistic page
  // write + body / tag / comment edits (bound to the current route page) plus the
  // index-level new / delete.
  const wiki = useWikiPage({
    name: wikiName,
    page: wikiPage,
    setWikiPage,
    setWikiList,
    refreshTimeline,
    refreshWikiList,
    notify,
  });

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

  // Once the board is showing (not loading, not on a detail page), honor a
  // pending quick-capture focus request from the global hotkey by focusing the
  // composer (SPEC#storage / SPEC#timeline).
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
  // Someday, SPEC#persistence). The store removes its `archived.md` row and pushes it into
  // `items`; we drop its index row locally and refresh the board + timeline. If
  // we were viewing its (read-only) detail, leave the detail route — it's now an
  // active item. Archiving is end-of-day only (no per-item archive, SPEC#persistence).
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

  // Restore a Cold item to the visible board. Cold is an ordinary active horizon
  // (the item already lives in `items`), so this is just a horizon change back to
  // Someday — a neutral re-triage horizon, mirroring the archived restore target
  // (SPEC#status-and-horizon). No file/index work: the Cold view is restore-only
  // but the data is live.
  const restoreCold = useCallback(
    (id: string) => changeHorizon(id, "someday"),
    [changeHorizon],
  );

  // Manual end-of-day (SPEC#timeline / SPEC#timeline / SPEC#layout): one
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
    navigate("#/notes"); // jump to the Daily notes view (also closes Settings)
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
        setLastEodSummary(summary);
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

  // Undo the most recent end-of-day (SPEC#timeline): main restores the day's
  // streams (logs / dailyTasks / notes) from its session-only snapshot and
  // broadcasts store-changed; the refresh here re-syncs them. Archived items are
  // left archived (by design). Resolves to `false` when there is nothing to undo.
  // Confirm first — it's a recovery action whose effect isn't obvious from the
  // rail icon (matches the window.confirm pattern used for deletes).
  const undoEndOfDay = useCallback(async () => {
    if (
      !(await confirm({
        title: "Undo end of day?",
        body: "This restores today's activity log, dailyTasks, and daily notes. Archived items stay archived.",
        confirmLabel: "Undo",
      }))
    )
      return;
    store
      .undoEndOfDay()
      .then((restored) => {
        setLastEodSummary(null);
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
  }, [refresh, notify, confirm]);

  // Start a fresh working-day session. If today's daily log
  // already exists, confirm first — a new session would overwrite it at the next
  // EOD. `refresh` re-pulls the session so the greeting updates.
  const startDay = useCallback(async () => {
    if (await store.dailyLogExists()) {
      if (
        !(await confirm({
          title: "A daily log for today already exists.",
          body: "Starting a new day will overwrite it at the next end of day. Continue?",
          confirmLabel: "Start day",
        }))
      )
        return;
    }
    await store.startDay();
    setLastEodSummary(null);
    await refresh();
  }, [refresh, confirm]);

  const togglePalette = useCallback(() => setPaletteOpen((o) => !o), []);

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Ids of the currently-visible top-level rows that have something to expand
  // (children or a detail body) — the targets of the bulk expand/collapse
  // toggle. Mirrors ListView's `expandable` predicate; detached cross-horizon
  // child rows (`node.parent`) aren't expandable there, so they're excluded.
  const expandableIds = useMemo(
    () =>
      boardNodes
        .filter(
          (n) =>
            n.parent === null &&
            (n.children.length > 0 || !!n.item.description),
        )
        .map((n) => n.item.id),
    [boardNodes],
  );
  // True when every expandable row in the current view is already open — drives
  // the toggle's icon/label and whether a click expands or collapses.
  const allExpanded =
    expandableIds.length > 0 && expandableIds.every((id) => expanded.has(id));
  // Bulk toggle: collapse all visible rows when they're all open, otherwise
  // expand them all. Operates only on the visible `expandableIds` so rows
  // expanded on other horizons keep their state (the Set is global, not
  // per-horizon).
  const toggleExpandAll = useCallback(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const allOpen =
        expandableIds.length > 0 && expandableIds.every((id) => next.has(id));
      for (const id of expandableIds) {
        if (allOpen) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, [expandableIds]);

  // The current List tab's top-level rows, in display order — the targets of the
  // "sink done to bottom" action. Detached cross-horizon child rows (`node.parent`)
  // aren't reorderable, so they're excluded (matching ListView's sortable set).
  const visibleTopIds = useMemo(
    () => boardNodes.filter((n) => n.parent === null).map((n) => n.item.id),
    [boardNodes],
  );
  // Offer the sink action whenever any finished (done/dropped) row is visible,
  // mirroring `canSortStarred` — the button stays put instead of flickering as
  // rows change status, and clicking when already in band order is a harmless
  // no-op. Visible top-level rows only.
  const canSortDone = useMemo(
    () =>
      boardNodes.some(
        (n) =>
          n.parent === null &&
          (n.item.status === "done" || n.item.status === "dropped"),
      ),
    [boardNodes],
  );
  const onSortDoneToBottom = useCallback(
    () => sortDoneToBottom(visibleTopIds),
    [sortDoneToBottom, visibleTopIds],
  );
  // Offer the "raise starred to top" action whenever any starred row is visible
  // — unlike `canSortDone` it doesn't require an out-of-band row, so the button
  // stays put instead of flickering as rows are re-pinned (clicking when already
  // sorted is a harmless no-op). Visible top-level rows only.
  const canSortStarred = useMemo(
    () => boardNodes.some((n) => n.parent === null && n.item.starred),
    [boardNodes],
  );
  const onSortStarredToTop = useCallback(
    () => sortStarredToTop(visibleTopIds),
    [sortStarredToTop, visibleTopIds],
  );

  const openDetail = useCallback((id: string) => navigate(`#/item/${id}`), []);
  const openDailyTask = useCallback(
    (id: string) => navigate(`#/daily-task/${id}`),
    [],
  );
  // The single "back" action behind every back affordance (the ‹ chevron, the
  // non-mac in-pane `← Back` buttons, the detail-band's post-delete back, and
  // Escape's overlay-close): step one entry back in history so a wikilink chain
  // (board → item → wiki) unwinds page by page. Falls back to the board when
  // there's nothing behind us (e.g. the app opened straight onto an overlay).
  const backToBoard = useCallback(
    () => (canGoBack ? goBack() : navigate("#/")),
    [canGoBack],
  );

  // Promote a daily task into a Todo item: confirm first (it's one-way and removes
  // the daily task — SPEC#daily-tasks), then create + remove via the store and open
  // the new item so the result is obvious.
  const handlePromoteDailyTask = useCallback(
    async (id: string) => {
      const ok = await confirm({
        title: "Promote to Todo?",
        body: "This daily task becomes a Todo item in your Inbox / Today, carrying its notes, tags, and comments. The daily task is removed.",
        confirmLabel: "Promote",
      });
      if (!ok) return;
      const item = await promoteDailyTask(id);
      if (item) {
        notify("Promoted to Todo.");
        navigate(`#/item/${item.id}`);
      }
    },
    [confirm, promoteDailyTask, notify],
  );

  // Selecting a main-column mode from the Rail navigates to that mode's hash
  // (`#/` / `#/notes` / `#/wiki` / `#/tags`), which leaves any overlaying page or
  // Settings and lands on the mode's main view — a real history entry, so Back
  // returns to the previous mode / page. While an overlay is up the Rail shows no
  // mode as selected (see `railMode`) — the "shadow" no-mode state.
  const selectMode = useCallback((m: MainMode) => navigate(hashForMode(m)), []);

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

  // The detail breadcrumb's root crumb jumps to the board list the item lives
  // on: leave the detail overlay (selectMode → "#/"), then select its horizon —
  // or the Archived view for a terminal-archived item.
  const openHorizon = useCallback(
    (h: Horizon) => {
      selectMode("todo");
      if (h === "archived") setArchived(true);
      else selectHorizon(h);
    },
    [selectMode, selectHorizon],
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

  const newDailyTask = useCallback(() => {
    setDailyTasksVisible(true); // persists through the hook
    setDailyTaskRegisterSignal((s) => s + 1);
  }, [setDailyTasksVisible]);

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
    dailyTaskCursorId,
    commentCursorId,
    commentEditingId,
    setCommentEditingId,
    commentReplyingId,
    setCommentReplyingId,
    editingLogId,
    setEditingLogId,
    replyingLogId,
    setReplyingLogId,
    menuSignal,
    cursorToBoard,
    cursorToTimeline,
    cursorToComment,
    composerArrowUp,
    composerFocused,
    commentComposerArrowUp,
    commentComposerFocused,
    runShortcut,
  } = useKeyboardNavigation({
    boardOrder,
    boardCursorOrder,
    kanbanGridIds,
    visibleTimeline,
    timelineOrder,
    dailyTaskOrder,
    commentOrder,
    activeComments,
    itemsRef,
    dailyTasksRef,
    cursorId,
    setCursorId,
    railMode,
    view,
    archived,
    cold: coldView,
    boardCollapsed,
    subPaneCollapsed,
    dailyTasksVisible,
    settingsOpen,
    showHelp,
    overlayRoute: !!(
      detailId ||
      wikiName ||
      dailyTaskId ||
      tagName ||
      settingsOpen
    ),
    commentSurface: !!(
      (detailId && detailItem) ||
      (dailyTaskId && dailyTask) ||
      wikiName
    ),
    // The center Activity pane shows on the same detail pages — but the day log
    // is entity-independent, so it stays up even when a daily task has left the
    // list (its page still renders the "no longer in list" body + the timeline).
    timelineSurface: !!((detailId && detailItem) || dailyTaskId || wikiName),
    commentsCollapsed,
    commentsReadOnly: !!(
      detailId &&
      detailItem &&
      detailItem.horizon === "archived"
    ),
    detailId,
    dailyTaskId,
    wikiName,
    tagName,
    changeStatus,
    moveCard,
    toggleDone,
    toggleStar,
    openDetail,
    deleteItem,
    toggleExpand,
    openDailyTask,
    toggleDailyTaskDone,
    toggleDailyTaskStar,
    deleteDailyTask,
    selectMode,
    changeView,
    cycleHorizon,
    selectHorizon,
    toggleBottom,
    toggleDailyTasks,
    focusComposer,
    quickAdd,
    newDailyTask,
    newWikiPage: wiki.newWikiPage,
    openSettings,
    togglePalette,
    endOfDay,
    backToBoard,
    goBack,
    goForward,
    setEditingItemId,
    setShowHelp,
    setBoardCollapsed,
    setArchived,
    setFilters,
    lastBoardView,
  });

  // The comment-pane state + callbacks App hands identically to every note
  // surface (item / dailyTask / wiki), bundled into one `commentPane` prop so the
  // three overlay branches stay in lock-step (mirrors `itemOps` / `noteOps`).
  // Only `commentOps` differs per surface and stays a separate prop.
  const commentPane = useMemo<CommentPaneProps>(
    () => ({
      commentCursorId: cursorRegion === "comments" ? commentCursorId : null,
      onCommentCursorTo: cursorToComment,
      commentEditingId,
      onCommentEditingDone: () => setCommentEditingId(null),
      commentReplyingId,
      onCommentReplyingDone: () => setCommentReplyingId(null),
      commentsActive:
        activeRegion === "comments" || activeRegion === "comment-composer",
      showSystemMessages: showSystemMessagesInComments,
      onToggleSystemMessages: toggleSystemMessagesInComments,
      // The comment composer is its own thing now (right column): ↑ jumps to the
      // newest comment and focus settles on the Comments region — NOT the center
      // capture composer's cross-up / composer-region handlers.
      onComposerArrowUp: commentComposerArrowUp,
      onComposerFocus: commentComposerFocused,
      subPaneHeight: commentsResize.size,
      onResizeSubPane: commentsResize.onPointerDown,
      collapsed: commentsCollapsed,
      onToggleCollapsed: toggleComments,
    }),
    [
      cursorRegion,
      commentCursorId,
      commentEditingId,
      setCommentEditingId,
      commentReplyingId,
      setCommentReplyingId,
      activeRegion,
      showSystemMessagesInComments,
      toggleSystemMessagesInComments,
      cursorToComment,
      commentComposerArrowUp,
      commentComposerFocused,
      commentsResize.size,
      commentsResize.onPointerDown,
      commentsCollapsed,
      toggleComments,
    ],
  );

  // The active comment surface (item / dailyTask / wiki), resolved from the
  // route — the one entity whose Comments pane the right column renders below the
  // Daily tasks list. Mirrors the keyboard hook's `commentSurface` flag exactly
  // (SPEC#layout): a detail item, an in-list daily task, or any wiki page (its
  // logs load a tick later, so we key off the name and default to []). Null on
  // every non-comment route (Todo / Notes / indexes / settings).
  const activeComment = useMemo(() => {
    if (detailId && detailItem)
      return {
        logs: detailItem.logs,
        commentOps: commentOpsForItem(detailItem.id),
        resetKey: detailItem.id,
        composerKey: `comment-composer-${detailItem.id}`,
        readOnly: detailItem.horizon === "archived",
      };
    if (wikiName)
      return {
        logs: wikiPage?.logs ?? [],
        commentOps: wiki.commentOps,
        resetKey: wikiName,
        composerKey: `wiki-comment-composer-${wikiName}`,
        readOnly: false,
      };
    if (dailyTaskId && dailyTask)
      return {
        logs: dailyTask.logs,
        commentOps: commentOpsForDailyTask(dailyTaskId),
        resetKey: dailyTaskId,
        composerKey: `dailyTask-comment-composer-${dailyTaskId}`,
        readOnly: false,
      };
    return null;
  }, [
    detailId,
    detailItem,
    wikiName,
    wikiPage,
    dailyTaskId,
    dailyTask,
    commentOpsForItem,
    commentOpsForDailyTask,
    wiki.commentOps,
  ]);

  // The built-in commands shown alongside the user's scripts in the ⌘K palette
  // (SPEC#commands) — the Layer-1 shortcut actions plus the palette-only horizon
  // jumps. Stable per platform; the labels/key hints come from the registry.
  const internalCommandList = useMemo(
    () => internalCommands(isMacPlatform()),
    [],
  );

  // Run a built-in palette command: dispatch the action (the same handler the
  // keyboard uses) and close the palette. Internal commands take no args and run
  // synchronously, so this never needs the external-command running/args flow.
  const runInternalCommand = useCallback(
    (id: string) => {
      runShortcut(id);
      setPaletteOpen(false);
    },
    [runShortcut],
  );

  // The working-day greeting, shown in the empty activity log
  // only in the morning (no session yet) or just after EOD (undo still offered).
  // When a session is running with no activity yet, leave it undefined so the
  // plain "No activity yet." shows instead.
  const dayGreeting =
    session.startedAt == null || session.canUndoEndOfDay ? (
      <DayGreeting
        session={session}
        summary={lastEodSummary}
        onStartDay={startDay}
        onUndo={undoEndOfDay}
      />
    ) : undefined;

  // The center Sub pane the Detail / Wiki / DailyTask pages mount below their body
  // (SPEC#layout): the day's Activity timeline + composer — the SAME TimelinePane
  // the Notes view embeds (no board, no TODO-capture toggle, no autofocus so the
  // page body keeps the cursor on open). Built once here and handed to each page
  // as `subPane`; only the mounted route renders it, so the single `composerRef`
  // (the ⌘↩ / quick-capture target) still binds to one composer at a time.
  const activitySubPane = (
    <TimelinePane
      ref={composerRef}
      timeline={visibleTimeline}
      showSystemMessages={showSystemMessages}
      onToggleSystemMessages={toggleSystemMessages}
      onOpenItem={openDetail}
      onOpenDailyTask={openDailyTask}
      onOpenWiki={openWiki}
      onSend={onSend}
      onEditLog={editNote}
      onRemoveLog={removeNote}
      onSetLogImportant={setNoteImportant}
      onSetReplyImportant={setNoteReplyImportant}
      onAddReply={addNoteReply}
      onEditReply={editNoteReply}
      onRemoveReply={removeNoteReply}
      emptyState={dayGreeting}
      composerKeys={composerKeys}
      collapsed={subPaneCollapsed}
      onToggleCollapsed={toggleBottom}
      subPaneHeight={subPaneResize.size}
      onResizeSubPane={subPaneResize.onPointerDown}
      cursorId={cursorRegion === "timeline" ? timelineCursorId : null}
      onCursorTo={cursorToTimeline}
      active={activeRegion === "timeline"}
      editingLogId={editingLogId}
      onEditingLogDone={() => setEditingLogId(null)}
      replyingLogId={replyingLogId}
      onReplyingLogDone={() => setReplyingLogId(null)}
      onComposerArrowUp={composerArrowUp}
      onComposerFocus={composerFocused}
    />
  );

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

  // Cold items for the Cold view: live `items` on the cold horizon, newest-
  // updated first. (Comparing ISO strings sorts chronologically.)
  const coldItems = useMemo(
    () =>
      items
        .filter((it) => it.horizon === "cold")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [items],
  );

  // The board body (List / Kanban / Horizon / Cold / Archived), hosted inside the
  // floating overlay (SPEC#timeline). Built every render but only mounted when the
  // board+log composite is shown (not loading, not on a detail page).
  const boardBody =
    !archived && !coldView && items.length === 0 ? (
      // Empty store (a fresh `ipc` install starts with no items) — SPEC#non-goals.
      <div className="grid place-items-center py-16 text-slate-400">
        <p className="text-sm">No tasks yet.</p>
      </div>
    ) : archived ? (
      <ArchivedView
        refs={archivedRefs}
        onOpen={openDetail}
        onRestore={restoreItem}
      />
    ) : coldView ? (
      <ColdView items={coldItems} onOpen={openDetail} onRestore={restoreCold} />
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
        onToggleUrgent={toggleUrgent}
        onToggleImportant={toggleImportant}
        onDelete={deleteItem}
        onAddSubitem={quickAddSubitem}
        onReorder={reorder}
        editingItemId={editingItemId}
        onEditingItemDone={() => setEditingItemId(null)}
        // Only the active region shows its cursor ring:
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
        onToggleUrgent={toggleUrgent}
        onToggleImportant={toggleImportant}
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
        onToggleUrgent={toggleUrgent}
        onToggleImportant={toggleImportant}
        onToggleDone={toggleDone}
        onMoveHorizon={moveHorizon}
      />
    );

  // The macOS titlebar's section label tracks the active route (mirroring the
  // main column's precedence below). The ‹ / › chevrons are history-driven now
  // (see the TitleBar render), independent of which route is up.
  const titleBarLabel: string = settingsOpen
    ? "Settings"
    : detailId && detailItem
      ? "Todo"
      : wikiName
        ? "Wiki"
        : dailyTaskId
          ? "Daily task notes"
          : tagName
            ? "Tag"
            : mode === "todo"
              ? "Todo"
              : mode === "notes"
                ? "Daily notes"
                : mode === "tags"
                  ? "Tags"
                  : "Wiki";

  // The working-day date, shown at the right of the macOS titlebar as a compact
  // YYYYMMDD stamp. Derived from the session's start time (the canonical "today",
  // not the wall clock — SPEC#persistence), so it stays fixed once `Start day`
  // opens the session. Undefined before a session exists, so the titlebar shows
  // only the section label until the day is locked in.
  // The working-day anchor as a YYYY-MM-DD key: the SOD-confirmed day, used both
  // for the titlebar stamp and as the reference "today" the age labels measure
  // against (DayAnchorProvider below). `null` before a session opens → the labels
  // fall back to the wall-clock today.
  const dayAnchor = session.startedAt
    ? localDayKey(new Date(session.startedAt))
    : null;
  const workspaceDate = dayAnchor ? dayAnchor.replace(/-/g, "") : undefined;

  // The context hint bar: on by default, toggled in
  // Settings (persisted). Its keys track the focused, on-screen cursor region —
  // `null` (globals only) when no cursor pane is up: Settings, a full-page route
  // (board/timeline gone, but the Daily tasks pane persists), the all-horizons
  // board (not cursor-navigable), or a collapsed pane.
  const hintBarVisible = settings?.hintBar ?? true;
  const hintRegion: HintRegion | null = settingsOpen
    ? null
    : region === "daily-task" && dailyTasksVisible
      ? "daily-task"
      : region === "comments" &&
          (detailId || dailyTaskId || wikiName) &&
          !subPaneCollapsed
        ? "comments"
        : detailId || wikiName || dailyTaskId || tagName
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

  // The pane-layout flags the document pages share, provided via context so they
  // needn't be drilled four-per-page (the board / Sub-pane panes keep their own
  // single `collapsed` prop). App still owns the state — the keyboard hook reads
  // and toggles it too.
  const paneLayout = useMemo(
    () => ({
      subPaneCollapsed,
      toggleBottom,
      dailyTasksVisible,
      toggleDailyTasks,
    }),
    [subPaneCollapsed, toggleBottom, dailyTasksVisible, toggleDailyTasks],
  );

  // Persistent two-column shell (SPEC#timeline): the icon rail is always present
  // (loading, detail, and board states alike); only the Main pane swaps. The
  // board+log composite stacks the TODO board pane over the activity log
  // in-flow (a maximized lens takes the whole column and hides the log); the
  // composer, hosted by TimelinePane, stays exposed in every state (the global
  // hotkey focuses it via `composerRef`).
  return (
    <PaneLayoutProvider value={paneLayout}>
      <DayAnchorProvider value={dayAnchor}>
        <ReplySendKeyProvider value={replyKeys}>
          <SpellCheckProvider value={settings?.spellCheck ?? false}>
            <div className="flex h-screen flex-col bg-white text-slate-800">
              {/* macOS only: a primary-colored unified titlebar painted by the renderer
          (the native one is hidden — see TitleBar / electron main). It hosts the
          active route's section label (the in-pane header is dropped on mac) plus
          the history-driven ‹ / › chevrons. */}
              {isMac && (
                <TitleBar
                  label={titleBarLabel}
                  canGoBack={canGoBack}
                  canGoForward={canGoForward}
                  onBack={goBack}
                  onForward={goForward}
                  workspaceDate={workspaceDate}
                  dailyTasksVisible={dailyTasksVisible}
                  onToggleDailyTasks={toggleDailyTasks}
                />
              )}
              <div className="flex min-h-0 flex-1">
                <Rail
                  onEndOfDay={endOfDay}
                  onSettings={openSettings}
                  mode={railMode}
                  onMode={onRailMode}
                  notesIndicator={dailyNotes.trim().length > 0}
                  onNewWiki={wiki.newWikiPage}
                  focusMode={subPaneCollapsed}
                  onToggleFocus={toggleBottom}
                />
                {settingsOpen ? (
                  // Full-screen settings (`#/settings`): spans everything right of the
                  // rail — the Main pane AND the Daily tasks pane — reading as an overlay
                  // that opened. Dismissed by its own X button / Escape (both call
                  // `onClose` → history back) or the titlebar ‹ chevron. The gear always
                  // wins over the other routes.
                  <div className="flex min-h-0 flex-1 flex-col">
                    <SettingsScreen
                      settings={settings}
                      loading={settingsLoading}
                      hasFileSystem={store.hasFileSystem}
                      pathsEditable={store.pathsEditable}
                      onClose={backToBoard}
                      onChangeVault={changeVault}
                      onChangeCommandsDir={changeCommandsDir}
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
                        // Initial load (SPEC#non-goals) — the `ipc` store starts empty and
                        // round-trips to main, so show a spinner until list() resolves.
                        <div className="grid h-full place-items-center text-slate-400">
                          <span className="text-sm">Loading…</span>
                        </div>
                      ) : detailId && detailItem ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <DetailPage
                            item={detailItem}
                            parent={detailParent}
                            subItems={items.filter(
                              (x) => x.parentId === detailItem.id,
                            )}
                            parentCandidates={parentCandidates(
                              items,
                              detailItem.id,
                            )}
                            onAddSubitem={addSubitem}
                            onReorderSubitems={reorderSubitems}
                            onSortSubitemsDoneToBottom={
                              sortSubitemsDoneToBottom
                            }
                            onSortSubitemsStarredToTop={
                              sortSubitemsStarredToTop
                            }
                            onPromote={promoteItem}
                            onBack={backToBoard}
                            onOpen={openDetail}
                            onOpenHorizon={openHorizon}
                            itemOps={itemOps}
                            noteOps={noteOps}
                            onRestore={restoreItem}
                            readOnly={detailItem.horizon === "archived"}
                            subPane={activitySubPane}
                          />
                        </div>
                      ) : wikiName ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <WikiPage
                            name={wikiName}
                            page={wikiPage}
                            loading={wikiLoading}
                            onBack={backToBoard}
                            onRename={wiki.onRename}
                            onDelete={wiki.onDelete}
                            onChangeBody={wiki.onChangeBody}
                            onAddTag={wiki.onAddTag}
                            onRemoveTag={wiki.onRemoveTag}
                            onToggleStar={wiki.onToggleStar}
                            subPane={activitySubPane}
                          />
                        </div>
                      ) : dailyTaskId ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <DailyTaskPage
                            dailyTask={dailyTask}
                            onBack={backToBoard}
                            onChangeNotes={changeDailyTaskNotes}
                            onToggleDone={toggleDailyTaskDone}
                            onToggleStar={toggleDailyTaskStar}
                            onPromote={handlePromoteDailyTask}
                            onAddTag={addDailyTaskTag}
                            onRemoveTag={removeDailyTaskTag}
                            subPane={activitySubPane}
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
                            onOpenDailyTask={openDailyTask}
                            dailyTasksVisible={dailyTasksVisible}
                            onToggleDailyTasks={toggleDailyTasks}
                          />
                        </div>
                      ) : mode === "wiki" ? (
                        // Wiki mode (SPEC#wiki): the standalone Wiki index takes over the
                        // whole column (a peer of the Todo / Daily-notes views, picked from
                        // the Rail toggle). Unlike those, it hosts no composer — it is a
                        // navigation surface; opening a row routes to its `#/wiki/:name`
                        // page. Switch back via the Rail's Todo / Notes toggle.
                        <div className="flex min-h-0 flex-1 flex-col">
                          <WikiListPage
                            pages={wikiList}
                            loading={wikiListLoading}
                            onOpen={openWiki}
                            onNew={wiki.newWikiPage}
                            onDelete={wiki.deleteWikiFromList}
                            onToggleStar={wiki.toggleWikiStarInList}
                            dailyTasksVisible={dailyTasksVisible}
                            onToggleDailyTasks={toggleDailyTasks}
                          />
                        </div>
                      ) : mode === "tags" ? (
                        // Tags mode (SPEC#tags): the cross-cutting tag index takes over
                        // the column (a peer of Todo / Notes / Wiki, picked from the
                        // Rail). Like Wiki it hosts no composer; opening a row routes to
                        // that tag's `#/tag/:name` search page.
                        <div className="flex min-h-0 flex-1 flex-col">
                          <TagsIndexPage
                            tags={tagList}
                            loading={tagListLoading}
                            onOpen={openTag}
                            dailyTasksVisible={dailyTasksVisible}
                            onToggleDailyTasks={toggleDailyTasks}
                          />
                        </div>
                      ) : mode === "notes" ? (
                        // Notes mode: the daily-notes document takes
                        // over the whole column as a full-page view (like Daily task notes),
                        // rather than floating over the log. The activity log + composer are
                        // pinned at the bottom (like DailyTaskPage's Comments pane); switch back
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
                            onOpenDailyTask={openDailyTask}
                            onOpenWiki={openWiki}
                            onSend={onSend}
                            onEditLog={editNote}
                            onRemoveLog={removeNote}
                            onSetLogImportant={setNoteImportant}
                            onSetReplyImportant={setNoteReplyImportant}
                            onAddReply={addNoteReply}
                            onEditReply={editNoteReply}
                            onRemoveReply={removeNoteReply}
                            emptyState={dayGreeting}
                            composerKeys={composerKeys}
                            subPaneHeight={subPaneResize.size}
                            onResizeSubPane={subPaneResize.onPointerDown}
                            logCursorId={
                              cursorRegion === "timeline"
                                ? timelineCursorId
                                : null
                            }
                            onLogCursorTo={cursorToTimeline}
                            logActive={activeRegion === "timeline"}
                            editingLogId={editingLogId}
                            onEditingLogDone={() => setEditingLogId(null)}
                            replyingLogId={replyingLogId}
                            onReplyingLogDone={() => setReplyingLogId(null)}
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
                          onOpenDailyTask={openDailyTask}
                          onOpenWiki={openWiki}
                          onSend={onSend}
                          onAddTodo={onAddTodo}
                          onEditLog={editNote}
                          onRemoveLog={removeNote}
                          onSetLogImportant={setNoteImportant}
                          onSetReplyImportant={setNoteReplyImportant}
                          onAddReply={addNoteReply}
                          onEditReply={editNoteReply}
                          onRemoveReply={removeNoteReply}
                          emptyState={dayGreeting}
                          composerKeys={composerKeys}
                          collapsed={subPaneCollapsed}
                          onToggleCollapsed={toggleBottom}
                          boardMaximized={
                            (view !== "list" || archived || coldView) &&
                            !boardCollapsed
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
                            cursorRegion === "timeline"
                              ? timelineCursorId
                              : null
                          }
                          onCursorTo={cursorToTimeline}
                          active={activeRegion === "timeline"}
                          editingLogId={editingLogId}
                          onEditingLogDone={() => setEditingLogId(null)}
                          replyingLogId={replyingLogId}
                          onReplyingLogDone={() => setReplyingLogId(null)}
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
                              horizonStatusFilter={horizonStatusFilter}
                              onHorizonStatusFilter={setHorizonStatusFilter}
                              filters={filters}
                              onFilters={setFilters}
                              archived={archived}
                              // Radio, not toggle: selecting Archived never un-toggles
                              // back to a horizon — you leave by picking another
                              // selection (which clears `archived`). Re-clicking is a
                              // no-op (SPEC#layout).
                              onSelectArchived={() => setArchived(true)}
                              // Cold is an ordinary active horizon (`horizon ===
                              // "cold"`) reached by its own icon, so selecting it just
                              // routes through selectHorizon (which leaves Archived /
                              // the all-horizons board).
                              cold={coldView}
                              onSelectCold={() => selectHorizon("cold")}
                              allExpanded={allExpanded}
                              // Bulk chevron toggle — only meaningful in list view,
                              // and only when there's at least one expandable row.
                              onToggleExpandAll={
                                expandableIds.length > 0
                                  ? toggleExpandAll
                                  : undefined
                              }
                              // List view only, and only when a finished row is
                              // visible (BoardPane hides it otherwise).
                              onSortDoneToBottom={
                                canSortDone ? onSortDoneToBottom : undefined
                              }
                              // List view only, and only when a starred row is
                              // visible (BoardPane hides it otherwise).
                              onSortStarredToTop={
                                canSortStarred ? onSortStarredToTop : undefined
                              }
                              collapsed={boardCollapsed}
                              onToggleCollapsed={() =>
                                setBoardCollapsed((c) => !c)
                              }
                              summary={boardSummary}
                              dailyTasksVisible={dailyTasksVisible}
                              onToggleDailyTasks={toggleDailyTasks}
                              onQuickAdd={quickAdd}
                              quickAdding={editingItemId !== null}
                            >
                              {boardBody}
                            </BoardPane>
                          }
                        />
                      )}
                    </main>
                    {/* Right column: the day-scoped Daily tasks list, with the active
                surface's Comments pane stacked below it (SPEC#layout — Comments
                moved out of the center Sub pane so the two never fight for the
                same band and the center stays free for the body / timeline).
                Toggling Daily tasks off hides the whole column, Comments included
                (the keyboard hook drops the comments/composer regions in lock-step
                — see `regionVisible`). The x-ResizeHandle is absolutely positioned
                on the column's left border; the Comments pane carries its own
                y-ResizeHandle at its top for the Daily-tasks ↔ Comments boundary.
                Double-clicking the x-handle collapses the column; when collapsed a
                thin strip stays pinned to the window's right edge so a second
                double-click reopens it. */}
                    {dailyTasksVisible ? (
                      <div
                        className="relative flex shrink-0 flex-col border-l border-slate-200"
                        style={{ width: dailyTasksResize.size }}
                      >
                        <ResizeHandle
                          axis="x"
                          onPointerDown={dailyTasksResize.onPointerDown}
                          onDoubleClick={toggleDailyTasks}
                          className="absolute inset-y-0 -left-0.5 z-30"
                        />
                        <DailyTaskPane
                          dailyTasks={dailyTasks}
                          onOpen={openDailyTask}
                          onAddDailyTasks={addDailyTasksList}
                          onToggleDone={toggleDailyTaskDone}
                          onToggleStar={toggleDailyTaskStar}
                          onRename={renameDailyTask}
                          onDelete={deleteDailyTask}
                          onReorder={reorderDailyTasks}
                          openRegisterSignal={dailyTaskRegisterSignal}
                          cursorId={
                            cursorRegion === "daily-task"
                              ? dailyTaskCursorId
                              : null
                          }
                          active={activeRegion === "daily-task"}
                        />
                        {activeComment && (
                          <CommentsRegion
                            {...commentPane}
                            logs={activeComment.logs}
                            commentOps={activeComment.commentOps}
                            resetKey={activeComment.resetKey}
                            composerKey={activeComment.composerKey}
                            readOnly={activeComment.readOnly}
                          />
                        )}
                      </div>
                    ) : (
                      <ResizeHandle axis="x" onDoubleClick={toggleDailyTasks} />
                    )}
                  </>
                )}
              </div>
              {/* Context hint bar (SPEC#layout): a thin footer of the focused pane's pressable
          keys, spanning the full width below the rail + main + dailyTasks. */}
              {hintBarVisible && <HintBar region={hintRegion} />}
              {/* Keyboard-shortcut cheat sheet (⌘?), a `fixed` overlay above everything. */}
              {showHelp && <ShortcutHelp onClose={() => setShowHelp(false)} />}
              {/* ⌘K Command palette (SPEC#commands), a `fixed` overlay. Jumping to
          Settings to configure the directory closes the palette first. */}
              {paletteOpen && (
                <CommandPalette
                  configured={!!settings?.commandsDir}
                  internalCommands={internalCommandList}
                  onRunInternal={runInternalCommand}
                  listCommands={store.listCommands}
                  onRun={runPaletteCommand}
                  onClose={() => setPaletteOpen(false)}
                  onConfigure={() => {
                    setPaletteOpen(false);
                    openSettings();
                  }}
                />
              )}
              {/* Transient toast — `fixed`, so it renders at the root regardless of the
          active route (incl. settings, which spans the main + DailyTasks area). */}
              {toastEl}
            </div>
          </SpellCheckProvider>
        </ReplySendKeyProvider>
      </DayAnchorProvider>
    </PaneLayoutProvider>
  );
}

export default App;
