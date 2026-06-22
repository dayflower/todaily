import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./index.css";
import { ArchivedView } from "./components/ArchivedView";
import { BoardPane } from "./components/BoardPane";
import { ColdView } from "./components/ColdView";
import { CommandPalette } from "./components/CommandPalette";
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
import { useConfirm } from "./contexts/ConfirmContext";
import { DayAnchorProvider } from "./contexts/DayAnchorContext";
import { PaneLayoutProvider } from "./contexts/PaneLayoutContext";
import { ReplySendKeyProvider } from "./contexts/ReplySendKeyContext";
import { SpellCheckProvider } from "./contexts/SpellCheckContext";
import { type CommandAction, validateActions } from "./domain/commandActions";
import type { Filters } from "./domain/selectors";
import type { Horizon, ItemOps, MainMode, NoteOps, View } from "./domain/types";
import { localDayKey } from "./domain/util";
import { useBoardDerivations } from "./hooks/useBoardDerivations";
import { useKeyboardNavigation } from "./hooks/useKeyboardNavigation";
import { useLazyRouteData } from "./hooks/useLazyRouteData";
import { navigate, useRoute } from "./hooks/useRoute";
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
import { useDragResize } from "./lib/useDragResize";
import { usePersistentToggle } from "./lib/usePersistentToggle";
import { store } from "./store";
import type { AppSettings, ExportSummary } from "./store/types";

export function App() {
  // Collapse the TODO board so the activity log gets full height (SPEC#timeline).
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
  // The Main pane's mode: `todo` shows the activity
  // log with the floating TODO board, `notes` swaps the whole column for the
  // full-page daily-notes document (like the Meeting notes view). Renderer-only
  // state — not persisted; defaults to `todo` on launch.
  const [mode, setMode] = useState<MainMode>("todo");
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
  // `meetingRegisterSignal` is bumped by ⌘⇧M to pop the Meetings-pane register
  // popover (which owns its own open/close state); `pendingComposerFocus` defers
  // the ⌘↩ "focus the composer" until the Sub pane has expanded and rendered.
  const [showHelp, setShowHelp] = useState(false);
  const [meetingRegisterSignal, setMeetingRegisterSignal] = useState(0);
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
  // stays a top-level planning overview unless the user opts in (SPEC#sub-todos).
  const [showHorizonSubtasks, setShowHorizonSubtasks] = useState(false);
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
  // Settings modal: `settingsOpen` toggles the
  // dialog; its contents (`settings`) are loaded on demand by `useLazyRouteData`.
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    changeDue,
    addTag,
    removeTag,
    changeDescription,
    changeNotes,
    commentOpsForItem,
    toggleStar,
    toggleDone,
    renameItem,
    deleteItem,
    moveCard,
    moveHorizon,
    reorder,
    sortDoneToBottom,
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
    commentOpsForMeeting,
    toggleMeetingDone,
    toggleMeetingStar,
    renameMeeting,
    deleteMeeting,
    reorderMeetings,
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
  // The Composer send/newline key pair (defaults to Enter-sends until the
  // settings load on mount), and the reply editor's pair — an explicit reply-only
  // pair, or the composer's when "match the composer" (the default).
  const composerKeys = resolveComposerKeys(settings);
  const { pair: replyKeys } = resolveReplyKeys(settings, composerKeys);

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

  // The id-taking item-mutation callbacks, bundled so the Task DetailPage takes
  // one `itemOps` prop instead of nine (mirrors the `commentOps` bundle). The
  // sources are stable `useCallback`s from the data hook, so the memo is stable.
  const itemOps = useMemo<ItemOps>(
    () => ({
      onChangeStatus: changeStatus,
      onChangeHorizon: changeHorizon,
      onChangeSize: changeSize,
      onChangeDue: changeDue,
      onToggleStar: toggleStar,
      onRename: renameItem,
      onToggleDone: toggleDone,
      onDelete: deleteItem,
      onAddTag: addTag,
      onRemoveTag: removeTag,
    }),
    [
      changeStatus,
      changeHorizon,
      changeSize,
      changeDue,
      toggleStar,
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
  // streams (logs / meetings / notes) from its session-only snapshot and
  // broadcasts store-changed; the refresh here re-syncs them. Archived items are
  // left archived (by design). Resolves to `false` when there is nothing to undo.
  // Confirm first — it's a recovery action whose effect isn't obvious from the
  // rail icon (matches the window.confirm pattern used for deletes).
  const undoEndOfDay = useCallback(async () => {
    if (
      !(await confirm({
        title: "Undo end of day?",
        body: "This restores today's activity log, meetings, and daily notes. Archived items stay archived.",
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

  // Settings: the gear opens the settings modal.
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

  // Pick the slash-commands directory from the settings page (SPEC#commands).
  // Unlike the vault root this applies immediately (the main process re-reads the
  // directory per command), so just store the merged result back.
  const changeCommandsDir = useCallback(() => {
    store
      .setCommandsDir()
      .then(setSettings)
      .catch((err) => {
        console.error("Todaily: set commands dir failed", err);
        notify("Could not change the commands folder.", "error");
      });
  }, [notify, setSettings]);

  // Apply one validated command action through the existing mutators, so App
  // stays the sole mutation owner that talks only to `store` (SPEC#commands).
  const dispatchCommandAction = useCallback(
    (action: CommandAction) => {
      if (action.action === "append-log") {
        // A literal note to the Timeline (not the composer's task-parsing path).
        store
          .appendLog(action.body)
          .then(() => refreshTimeline())
          .catch((err) => {
            console.error("Todaily: command append-log failed", err);
            notify("Could not append the log entry.", "error");
          });
      } else if (action.action === "create-meeting") {
        // Reuse the Meetings add (titles + optional per-item notes); reveal the
        // pane so the result shows.
        setMeetingsVisible(true);
        addMeetingsList(action.items);
      }
    },
    [refreshTimeline, notify, addMeetingsList, setMeetingsVisible],
  );

  // Record a command's outcome as a `command.run` system-log line (SPEC#commands)
  // and refresh the timeline so it shows. Best-effort — a logging failure must
  // not mask the command's own result.
  const recordCommandRun = useCallback(
    (message: string) => {
      store
        .logCommandRun(message)
        .then(() => refreshTimeline())
        .catch((err) => console.error("Todaily: log command run failed", err));
    },
    [refreshTimeline],
  );

  // Run a palette command (SPEC#commands): execute it via the store, validate the
  // JSON it printed into actions, dispatch them, write a system-log line for the
  // run (success/failure + any stderr), and toast a short status. Resolves `true`
  // when the palette should close. App owns this (not the palette) to keep all
  // mutation here.
  const runPaletteCommand = useCallback(
    async (name: string, args: string[]): Promise<boolean> => {
      let result: Awaited<ReturnType<typeof store.runCommand>>;
      try {
        result = await store.runCommand(name, args);
      } catch (err) {
        console.error("Todaily: run command failed", err);
        notify("Could not run the command.", "error");
        recordCommandRun(`Command “${name}” could not be run.`);
        return false;
      }
      // A failed run (non-zero exit, timeout, bad JSON): log the reason + stderr.
      if (!result.ok) {
        const reason = result.error ?? "unknown error";
        notify(reason, "error");
        const lines = [`Command “${name}” failed: ${reason}`];
        if (result.stderr) lines.push(result.stderr);
        recordCommandRun(lines.join("\n"));
        return false;
      }
      // A successful run: dispatch the valid actions, note any rejected ones.
      const { valid, errors } = validateActions(result.output);
      for (const action of valid) dispatchCommandAction(action);
      const summary =
        valid.length > 0
          ? `applied ${valid.length} action${valid.length > 1 ? "s" : ""}`
          : "no actions";
      const lines = [`Ran command “${name}” — ${summary}.`];
      if (errors.length > 0) lines.push(...errors);
      if (result.stderr) lines.push(result.stderr);
      recordCommandRun(lines.join("\n"));
      if (errors.length > 0) notify(errors.join(" "), "error");
      else notify(`Ran “${name}” — ${summary}.`);
      // Close unless the command produced only errors and applied nothing.
      return errors.length === 0 || valid.length > 0;
    },
    [notify, dispatchCommandAction, recordCommandRun],
  );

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
  // Offer the action only when the sink would actually reorder something. The
  // three bands are open → done → dropped, so it's useful when an open row
  // coexists with any terminal row, OR when both terminal kinds are present (so
  // done can be ordered above dropped). Visible top-level rows only.
  const canSortDone = useMemo(() => {
    let open = false;
    let done = false;
    let dropped = false;
    for (const n of boardNodes) {
      if (n.parent !== null) continue;
      if (n.item.status === "done") done = true;
      else if (n.item.status === "dropped") dropped = true;
      else open = true;
    }
    return (open && (done || dropped)) || (done && dropped);
  }, [boardNodes]);
  const onSortDoneToBottom = useCallback(
    () => sortDoneToBottom(visibleTopIds),
    [sortDoneToBottom, visibleTopIds],
  );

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
    if (detailId && detailItem)
      commentOpsForItem(detailItem.id).onRemoveComment(commentId);
    else if (meetingId && meetingItem)
      commentOpsForMeeting(meetingItem.id).onRemoveComment(commentId);
    else if (wikiName && wikiPage) wiki.commentOps.onRemoveComment(commentId);
  };
  const removeActiveCommentReply = (commentId: string, replyId: string) => {
    if (detailId && detailItem)
      commentOpsForItem(detailItem.id).onRemoveCommentReply(commentId, replyId);
    else if (meetingId && meetingItem)
      commentOpsForMeeting(meetingItem.id).onRemoveCommentReply(
        commentId,
        replyId,
      );
    else if (wikiName && wikiPage)
      wiki.commentOps.onRemoveCommentReply(commentId, replyId);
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
    runShortcut,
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
    cold: coldView,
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
    toggleMeetingStar,
    deleteMeeting,
    selectMode,
    changeView,
    cycleHorizon,
    selectHorizon,
    toggleBottom,
    toggleMeetings,
    focusComposer,
    quickAdd,
    newMeeting,
    newWikiPage: wiki.newWikiPage,
    openSettings,
    togglePalette,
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

  // The pane-layout flags the document pages share, provided via context so they
  // needn't be drilled four-per-page (the board / Sub-pane panes keep their own
  // single `collapsed` prop). App still owns the state — the keyboard hook reads
  // and toggles it too.
  const paneLayout = useMemo(
    () => ({
      subPaneCollapsed,
      toggleBottom,
      meetingsVisible,
      toggleMeetings,
    }),
    [subPaneCollapsed, toggleBottom, meetingsVisible, toggleMeetings],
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
          active route's header (the in-pane header is dropped on mac) — a plain
          section label for the board / notes modes, "← Back │ <section>" for
          sub-pages (see `titleBarHeader`). */}
              {isMac && (
                <TitleBar
                  label={titleBarHeader.label}
                  onBack={titleBarHeader.onBack}
                  workspaceDate={workspaceDate}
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
                  onNewWiki={wiki.newWikiPage}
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
                      hasFileSystem={store.hasFileSystem}
                      pathsEditable={store.pathsEditable}
                      onClose={() => setSettingsOpen(false)}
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
                            onAddSubitem={addSubitem}
                            onPromote={promoteItem}
                            onBack={backToBoard}
                            onOpen={openDetail}
                            itemOps={itemOps}
                            noteOps={noteOps}
                            commentOps={commentOpsForItem(detailItem.id)}
                            commentCursorId={
                              cursorRegion === "comments"
                                ? commentCursorId
                                : null
                            }
                            onCommentCursorTo={cursorToComment}
                            commentEditingId={commentEditingId}
                            onCommentEditingDone={() =>
                              setCommentEditingId(null)
                            }
                            commentReplyingId={commentReplyingId}
                            onCommentReplyingDone={() =>
                              setCommentReplyingId(null)
                            }
                            commentsActive={activeRegion === "comments"}
                            onComposerArrowUp={composerArrowUp}
                            onComposerFocus={composerFocused}
                            onRestore={restoreItem}
                            readOnly={detailItem.horizon === "archived"}
                            subPaneHeight={subPaneResize.size}
                            onResizeSubPane={subPaneResize.onPointerDown}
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
                            commentOps={wiki.commentOps}
                            commentCursorId={
                              cursorRegion === "comments"
                                ? commentCursorId
                                : null
                            }
                            onCommentCursorTo={cursorToComment}
                            commentEditingId={commentEditingId}
                            onCommentEditingDone={() =>
                              setCommentEditingId(null)
                            }
                            commentReplyingId={commentReplyingId}
                            onCommentReplyingDone={() =>
                              setCommentReplyingId(null)
                            }
                            commentsActive={activeRegion === "comments"}
                            onComposerArrowUp={composerArrowUp}
                            onComposerFocus={composerFocused}
                            subPaneHeight={subPaneResize.size}
                            onResizeSubPane={subPaneResize.onPointerDown}
                          />
                        </div>
                      ) : meetingId ? (
                        <div className="flex min-h-0 flex-1 flex-col">
                          <MeetingPage
                            meeting={meetingItem}
                            onBack={backToBoard}
                            onChangeNotes={changeMeetingNotes}
                            onToggleStar={toggleMeetingStar}
                            onAddTag={addMeetingTag}
                            onRemoveTag={removeMeetingTag}
                            commentOps={commentOpsForMeeting(meetingId)}
                            commentCursorId={
                              cursorRegion === "comments"
                                ? commentCursorId
                                : null
                            }
                            onCommentCursorTo={cursorToComment}
                            commentEditingId={commentEditingId}
                            onCommentEditingDone={() =>
                              setCommentEditingId(null)
                            }
                            commentReplyingId={commentReplyingId}
                            onCommentReplyingDone={() =>
                              setCommentReplyingId(null)
                            }
                            commentsActive={activeRegion === "comments"}
                            onComposerArrowUp={composerArrowUp}
                            onComposerFocus={composerFocused}
                            subPaneHeight={subPaneResize.size}
                            onResizeSubPane={subPaneResize.onPointerDown}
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
                            meetingsVisible={meetingsVisible}
                            onToggleMeetings={toggleMeetings}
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
                            meetingsVisible={meetingsVisible}
                            onToggleMeetings={toggleMeetings}
                          />
                        </div>
                      ) : mode === "notes" ? (
                        // Notes mode: the daily-notes document takes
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
                              // List view only, and only when there's a done row
                              // to sink below a still-open one (BoardPane hides
                              // it otherwise).
                              onSortDoneToBottom={
                                canSortDone ? onSortDoneToBottom : undefined
                              }
                              collapsed={boardCollapsed}
                              onToggleCollapsed={() =>
                                setBoardCollapsed((c) => !c)
                              }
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
                          onToggleStar={toggleMeetingStar}
                          onRename={renameMeeting}
                          onDelete={deleteMeeting}
                          onReorder={reorderMeetings}
                          width={meetingsResize.size}
                          openRegisterSignal={meetingRegisterSignal}
                          cursorId={
                            cursorRegion === "meeting" ? meetingCursorId : null
                          }
                          active={activeRegion === "meeting"}
                        />
                      </div>
                    ) : (
                      <ResizeHandle axis="x" onDoubleClick={toggleMeetings} />
                    )}
                  </>
                )}
              </div>
              {/* Context hint bar (SPEC#layout): a thin footer of the focused pane's pressable
          keys, spanning the full width below the rail + main + meetings. */}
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
          active route (incl. settings, which spans the main + Meetings area). */}
              {toastEl}
            </div>
          </SpellCheckProvider>
        </ReplySendKeyProvider>
      </DayAnchorProvider>
    </PaneLayoutProvider>
  );
}

export default App;
