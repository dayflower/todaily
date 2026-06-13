import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  findKanbanPos,
  flattenListOrder,
  flattenTimelineOrder,
  kanbanMove,
  nextCursor,
  resolveCursor,
} from "./domain/navigation";
import { parseMessage } from "./domain/parseMessage";
import {
  applyFilters,
  boardTree,
  byHorizon,
  childMap,
  childStats,
  type Filters,
  horizonOccupancy,
  kanbanColumns,
  moveTopLevel,
} from "./domain/selectors";
import { subitemDrafts } from "./domain/subitems";
import {
  type CommentEntry,
  HORIZON_LABEL,
  type Horizon,
  type LogEntry,
  type MainMode,
  type MeetingItem,
  type NewTaskItem,
  type Size,
  STATUS_ORDER,
  type Status,
  type TaskItem,
  type View,
  type WikiPage as WikiPageModel,
} from "./domain/types";
import { newString } from "./lib/hqid7";
import { isMac } from "./lib/platform";
import { type HintRegion, ShortcutId } from "./lib/shortcuts";
import { useDragResize } from "./lib/useDragResize";
import { useKeybindings } from "./lib/useKeybindings";
import { store } from "./store";
import type {
  AppSettings,
  ArchivedRef,
  SessionState,
  TagCount,
  TagSearchResult,
  WikiRef,
} from "./store/types";

// The keyboard-cursor pane (PLAN-KEYBOARD Phase C). Single-key commands act on
// the active region's cursor; `Tab` / `Shift+Tab` cycle the visible ones.
// `composer` has no synthetic cursor — it means "focus is in the activity-log
// composer"; it joins the Tab cycle and couples with the timeline via ↑/↓.
// `main` is the overlay-route Main pane (Task detail / Wiki / Meeting page body);
// it has no synthetic cursor either — it joins the Tab cycle and is navigated by
// native focus / clicks. The Todo board's Main pane stays `board` (it has a
// roving cursor). So the logical "Main pane" maps to `board` OR `main`.
type Region =
  | "board"
  | "main"
  | "timeline"
  | "meeting"
  | "composer"
  | "comments";

// Defaults for the store-owned `NewTaskItem` shape; callers fill title / status and
// override the rest. `horizon` defaults to `today` (the Composer's landing
// horizon); the subitem path overrides it to inherit the parent's.
function draftOf(
  over: Partial<NewTaskItem> & { title: string; status: Status },
): NewTaskItem {
  return {
    description: "",
    notes: "",
    comments: [],
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    starred: false,
    size: null,
    tags: [],
    parentId: null,
    ...over,
  };
}

// Tiny hash router so the detail view is a real, back-button-able page.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

function navigate(hash: string) {
  window.location.hash = hash;
}

export function App() {
  const [items, setItems] = useState<TaskItem[]>([]);
  // The day-scoped activity-log timeline: one unified `LogEntry[]` (user notes
  // interleaved with system milestone lines, PLAN-UNIFIED-LOG §1). Loaded on
  // mount and refreshed after sends, item mutations that surface as system
  // messages, and main-initiated changes.
  const [timeline, setTimeline] = useState<LogEntry[]>([]);
  // The day-scoped Meetings list shown in the right pane. Loaded on mount and
  // refreshed alongside `items` (end-of-day clears it via the store broadcast).
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  // Collapse the TODO board so the activity log gets full height (SPEC §5.10).
  const [boardCollapsed, setBoardCollapsed] = useState(false);
  // Collapse the Sub pane to just its header bar — ONE shared flag for both
  // the activity log (timeline + composer, Todo/Notes) and the document-page
  // Comments panes (Detail/Wiki/Meeting), so "hide the Sub pane" is a single
  // preference. Hands the freed space to whatever's above (board / notes / body);
  // the mirror of `boardCollapsed`. Persisted like the other pane prefs.
  const [subPaneCollapsed, setSubPaneCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("todaily.subPaneCollapsed") === "true";
    } catch {
      return false;
    }
  });
  const toggleBottom = useCallback(() => {
    setSubPaneCollapsed((v) => {
      const next = !v;
      try {
        localStorage.setItem("todaily.subPaneCollapsed", String(next));
      } catch {
        // ignore persistence failures
      }
      return next;
    });
  }, []);
  // Whether the timeline shows system "milestone" lines (item / meeting / wiki
  // events) alongside the user's notes. A view preference (default on),
  // persisted like the other pane prefs; the toggle lives in the Activity
  // header (TimelinePane). When off, system entries are filtered out of the
  // rendered timeline AND the keyboard-cursor order, so the cursor can't land
  // on a hidden line.
  const [showSystemMessages, setShowSystemMessages] = useState<boolean>(() => {
    try {
      return localStorage.getItem("todaily.showSystemMessages") !== "false";
    } catch {
      return true;
    }
  });
  const toggleSystemMessages = useCallback(() => {
    setShowSystemMessages((v) => {
      const next = !v;
      try {
        localStorage.setItem("todaily.showSystemMessages", String(next));
      } catch {
        // ignore persistence failures
      }
      return next;
    });
  }, []);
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
  const [meetingsVisible, setMeetingsVisible] = useState<boolean>(() => {
    try {
      return localStorage.getItem("todaily.meetingsVisible") !== "false";
    } catch {
      return true;
    }
  });
  const toggleMeetings = useCallback(() => {
    setMeetingsVisible((v) => {
      const next = !v;
      try {
        localStorage.setItem("todaily.meetingsVisible", String(next));
      } catch {
        // ignore persistence failures
      }
      return next;
    });
  }, []);
  // The Main pane's mode (PLAN-DAILY-NOTES Phase 4): `todo` shows the activity
  // log with the floating TODO board, `notes` swaps the whole column for the
  // full-page daily-notes document (like the Meeting notes view). Renderer-only
  // state — not persisted; defaults to `todo` on launch.
  const [mode, setMode] = useState<MainMode>("todo");
  // The day-scoped daily-notes document (PLAN-DAILY-NOTES §1.1): one editable
  // Markdown string. Loaded alongside `timeline` / `meetings` so a post-EOD
  // re-sync clears it; edits autosave (debounced) through the store.
  const [dailyNotes, setDailyNotes] = useState("");
  // The working-day session (PLAN-WORKDAY §4.3): when it started, whether the
  // last EOD can still be undone, and the day the last EOD finalized. Loaded
  // alongside the timeline and refreshed on every re-sync, so it survives a
  // re-sync / reflects a relaunch (the EOD snapshot lives in main). `startedAt`
  // is the persisted session; the rest is session-only.
  const [session, setSession] = useState<SessionState>({
    startedAt: null,
    canUndoEndOfDay: false,
    lastSessionDay: null,
  });
  // Minutes worked in the session the most recent EOD just closed (PLAN-WORKDAY
  // §6.1), for the post-EOD greeting. Set on EOD, cleared on undo / start-day.
  const [lastWorkedMinutes, setLastWorkedMinutes] = useState<number | null>(
    null,
  );
  // The store is genuinely async in `ipc` mode (round-trips to main), so the
  // first load has a real loading state; failures surface as a transient toast.
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{
    text: string;
    tone: "info" | "error";
  } | null>(null);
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
  // A live mirror of `items` so mutators can read the current record without a
  // stale closure, and capture a precise snapshot for optimistic rollback.
  const itemsRef = useRef<TaskItem[]>(items);
  itemsRef.current = items;
  // A live mirror of `meetings` so the optimistic meeting mutators read the
  // current record (and snapshot for rollback) without a stale closure.
  const meetingsRef = useRef<MeetingItem[]>(meetings);
  meetingsRef.current = meetings;

  // Transient notification (write-failure rollback, end-of-day result). Auto-clears.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback(
    (text: string, tone: "info" | "error" = "info") => {
      setToast({ text, tone });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 4000);
    },
    [],
  );

  // Pull the full dataset (items + timeline) from the store into state — used
  // for the initial load and to re-sync after a main-initiated mutation (SPEC
  // §4.4). The timeline is folded in here so end-of-day / restore broadcasts
  // refresh it too.
  const refresh = useCallback(
    () =>
      Promise.all([
        store.list(),
        store.timeline(),
        store.listMeetings(),
        store.getDailyNotes(),
        store.getSessionState(),
      ])
        .then(([loaded, tl, ms, notes, sess]) => {
          setItems(loaded);
          setTimeline(tl);
          setMeetings(ms);
          setDailyNotes(notes);
          setSession(sess);
        })
        .catch((err) => {
          console.error("Todaily: load failed", err);
          notify("Failed to load tasks.", "error");
        }),
    [notify],
  );

  // Refresh only the timeline (cheap, single-user) after an optimistic item
  // mutation that may surface as a curated system message (create / done /
  // archive / delete), without clobbering the optimistic `items` state.
  const refreshTimeline = useCallback(
    () =>
      store
        .timeline()
        .then(setTimeline)
        .catch((err) => console.error("Todaily: timeline load failed", err)),
    [],
  );

  // Reload the archived index rows (PLAN-FILE-STORAGE Phase 6). Cheap; called on
  // entering the Archived view and after end-of-day archives new items.
  const refreshArchived = useCallback(
    () =>
      store
        .archivedRefs()
        .then(setArchivedRefs)
        .catch((err) => console.error("Todaily: archived load failed", err)),
    [],
  );

  // Respond to the global quick-capture hotkey (SPEC §6.3): show the active
  // board (leaving the detail page / Archived view) and flag the composer — the
  // single capture surface (SPEC §5.10) — to be focused once it has rendered.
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
  }, []);

  // Load everything from the store on mount (SPEC §4.4), and subscribe to
  // main-initiated changes (end-of-day, restore, future import) so the board
  // re-syncs when main mutates the data itself (SPEC §4.4 / §6.3), plus the global
  // quick-capture hotkey. With the in-memory store these subscriptions are
  // no-ops; with IpcStore they listen on store-changed / focus-capture.
  useEffect(() => {
    let alive = true;
    Promise.all([
      store.list(),
      store.timeline(),
      store.listMeetings(),
      store.getDailyNotes(),
      store.getSessionState(),
    ]).then(
      ([loaded, tl, ms, notes, sess]) => {
        if (!alive) return;
        setItems(loaded);
        setTimeline(tl);
        setMeetings(ms);
        setDailyNotes(notes);
        setSession(sess);
        setLoading(false);
      },
      (err) => {
        if (!alive) return;
        console.error("Todaily: initial load failed", err);
        setLoading(false);
        notify("Failed to load tasks.", "error");
      },
    );
    const unsubscribe = store.subscribe(() => {
      void refresh();
    });
    const unsubscribeCapture = store.onFocusCapture(focusCapture);
    return () => {
      alive = false;
      unsubscribe();
      unsubscribeCapture();
    };
  }, [refresh, notify, focusCapture]);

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
  const [archived, setArchived] = useState(false);
  // Archived items live in the Markdown file tree, not in `items` (PLAN-FILE-
  // STORAGE Phase 6): the Archived view lists these index rows, and an archived
  // item's DetailPage is fetched on demand into `archivedDetail`.
  const [archivedRefs, setArchivedRefs] = useState<ArchivedRef[]>([]);
  const [archivedDetail, setArchivedDetail] = useState<TaskItem | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // The keyboard cursor (PLAN-KEYBOARD Layer 2): the id of the cursored board
  // row (not an index — so it survives list changes; a re-resolve effect below
  // keeps it valid). `null` until the first arrow press or hover lands it.
  const [cursorId, setCursorId] = useState<string | null>(null);
  // The active keyboard region (PLAN-KEYBOARD Phase C): which pane the single-key
  // cursor commands act on. `Tab` / `Shift+Tab` cycle the visible panes; a
  // pointer landing on a pane also makes it active (the `cursorTo*` wrappers).
  // Each region keeps its own cursor id below, so switching panes restores the
  // cursor where it was.
  const [region, setRegion] = useState<Region>("board");
  // The "blurred" visual state (focus feedback): when `true`, the focused pane's
  // underline AND every cursor ring render as if inactive, but `region` and each
  // per-pane cursor id below are RETAINED — so Esc dims the focus cue while
  // keeping where the keyboard is, and a follow-up Tab un-hides and moves on.
  const [paneFocusHidden, setPaneFocusHidden] = useState(false);
  // Whether the active region's item cursor ring is shown. A pane gains focus by
  // CLICK with the ring OFF (`false`) — the underline lights, but the cursor only
  // turns on with the first ↑/↓ (or when Tab / an arrow-crossing seeds it). Esc
  // hides both; the first arrow after Esc restores the pane AND the ring.
  const [cursorVisible, setCursorVisible] = useState(false);
  const [timelineCursorId, setTimelineCursorId] = useState<string | null>(null);
  const [meetingCursorId, setMeetingCursorId] = useState<string | null>(null);
  // The cursor over the comment list of the active overlay route (item detail /
  // meeting / wiki). Like the others it holds an id, not an index, so it survives
  // adds/removes (a re-resolve effect below keeps it valid). `null` until the
  // first arrow press lands it — so the cursor ring + always-on delete button
  // appear only once the keyboard is actually driving the list.
  const [commentCursorId, setCommentCursorId] = useState<string | null>(null);
  // The timeline entry the `e` key opened for inline edit (user entries only),
  // mirroring the board's `editingItemId`. TimelinePane enters edit mode when an
  // entry id matches and clears this on commit / cancel.
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  // Keyboard menu open signal (PLAN-KEYBOARD Phase B): `s` / `v` on the cursor
  // row open its status menu / horizon submenu without a click. A monotonic `n`
  // (bumped per press) lets the targeted control edge-detect and re-open even on
  // a repeat press; `id`/`kind` route it to the right row + control.
  const [menuSignal, setMenuSignal] = useState<{
    id: string;
    kind: "status" | "horizon";
    n: number;
  } | null>(null);
  // The standalone Wiki page for the active `#/wiki/:name` route (SPEC §6.7),
  // loaded on demand; `null` means not-yet-created (the editor opens empty).
  const [wikiPage, setWikiPage] = useState<WikiPageModel | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);
  // The standalone Wiki index (`#/wiki`, SPEC §6.7): every wiki page in the vault
  // (names + mtime), loaded on entering the index and after a create/delete.
  const [wikiList, setWikiList] = useState<WikiRef[]>([]);
  const [wikiListLoading, setWikiListLoading] = useState(false);
  // Cross-cutting tag search (`#/tag/:name`, SPEC §6.8): results for the active
  // tag, loaded on demand; `null` means not-yet-loaded (the page shows a spinner).
  const [tagResult, setTagResult] = useState<TagSearchResult | null>(null);
  const [tagLoading, setTagLoading] = useState(false);
  // The Tags index (`tags` mode, SPEC §6.8): every tag in the working set with
  // its count, loaded when the index is on screen.
  const [tagList, setTagList] = useState<TagCount[]>([]);
  const [tagListLoading, setTagListLoading] = useState(false);
  // Settings modal (PLAN-FILE-STORAGE Phase 5.1): `settingsOpen` toggles the
  // dialog; its contents are loaded on demand when it opens.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  // The Composer send/newline key assignment (defaults to Enter-sends until the
  // settings load on mount).
  const enterToSend = settings?.enterToSend ?? true;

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

  const hash = useHashRoute();
  const detailId = hash.startsWith("#/item/")
    ? hash.slice("#/item/".length)
    : null;
  // Standalone Wiki page route (SPEC §6.7): `#/wiki/<name>`, name URL-encoded so
  // it survives spaces / punctuation in the hash. The Wiki *index* is not a route
  // — it is the `wiki` main-column mode (the Rail toggle), shown below when no
  // page/detail/meeting route is active.
  const wikiName = hash.startsWith("#/wiki/")
    ? decodeURIComponent(hash.slice("#/wiki/".length)) || null
    : null;
  // Meeting notes route (`#/meeting/<id>`); the id is plain (hqid7 Base58).
  const meetingId = hash.startsWith("#/meeting/")
    ? hash.slice("#/meeting/".length)
    : null;
  // Cross-cutting tag search route (SPEC §6.8): `#/tag/<name>`, name URL-encoded
  // (clicking a `#foo` token in any editor routes here, MarkdownEditor default).
  const tagName = hash.startsWith("#/tag/")
    ? decodeURIComponent(hash.slice("#/tag/".length)) || null
    : null;
  // The Wiki index is showing when `wiki` mode is selected and no overlaying
  // route (a wiki page, item detail, meeting, or settings) is active. Drives both
  // the list load (re-runs when returning from a page, picking up new pages) and
  // the render branch below.
  const wikiListVisible =
    mode === "wiki" &&
    !wikiName &&
    !detailId &&
    !meetingId &&
    !tagName &&
    !settingsOpen;
  // The Tags index is showing when `tags` mode is selected and no overlaying
  // route (a tag search page, item / wiki / meeting detail, or settings) is up.
  const tagsIndexVisible =
    mode === "tags" &&
    !tagName &&
    !wikiName &&
    !detailId &&
    !meetingId &&
    !settingsOpen;

  // The Rail highlights a mode only when that mode's main view is actually on
  // screen. Any overlaying page (item / wiki / meeting detail) or the Settings
  // overlay is "no mode" — all three Rail toggles show unselected (the shadow
  // state). Back returns to the preserved `mode`.
  const railMode: MainMode | null =
    detailId || wikiName || meetingId || tagName || settingsOpen ? null : mode;

  // Live mirrors of the board state so the keyboard dispatcher reads the current
  // mode / view / horizon without a stale closure (it binds once via a ref).
  const railModeRef = useRef(railMode);
  railModeRef.current = railMode;
  const viewRef = useRef(view);
  viewRef.current = view;
  const horizonRef = useRef(horizon);
  horizonRef.current = horizon;
  // Mirrors for the keyboard cursor dispatcher (PLAN-KEYBOARD Layer 2): it binds
  // once via a ref and reads the live cursor / board-visibility / row order
  // without a stale closure. `boardOrderRef` / `prevBoardOrderRef` are assigned
  // below, once `boardOrder` is derived.
  const cursorIdRef = useRef(cursorId);
  cursorIdRef.current = cursorId;
  const archivedRef = useRef(archived);
  archivedRef.current = archived;
  const boardCollapsedRef = useRef(boardCollapsed);
  boardCollapsedRef.current = boardCollapsed;
  const boardOrderRef = useRef<string[]>([]);
  const prevBoardOrderRef = useRef<string[]>([]);
  // Phase C: the active region + each pane's cursor, plus the order/visibility
  // mirrors the dispatcher reads. `boardCursorOrderRef` is the board's validity
  // order (List flatten or Kanban grid flattened — assigned below once derived);
  // `kanbanGridIdsRef` is the 2-D grid (one id list per status column) for grid
  // nav, and `kanbanRowMemoRef` the remembered vertical index across left/right.
  const regionRef = useRef(region);
  regionRef.current = region;
  const paneFocusHiddenRef = useRef(paneFocusHidden);
  paneFocusHiddenRef.current = paneFocusHidden;
  const cursorVisibleRef = useRef(cursorVisible);
  cursorVisibleRef.current = cursorVisible;
  // The region to *render* the pane underline for: `null` while blurred (Esc), so
  // every underline check reads `activeRegion === X` and dims in one move without
  // losing the retained `region`.
  const activeRegion: Region | null = paneFocusHidden ? null : region;
  // The region to *render* the item cursor ring for: additionally `null` until the
  // ring is armed (a click focuses the pane but leaves the ring off until ↑/↓).
  const cursorRegion: Region | null =
    paneFocusHidden || !cursorVisible ? null : region;
  const timelineCursorIdRef = useRef(timelineCursorId);
  timelineCursorIdRef.current = timelineCursorId;
  const meetingCursorIdRef = useRef(meetingCursorId);
  meetingCursorIdRef.current = meetingCursorId;
  const commentCursorIdRef = useRef(commentCursorId);
  commentCursorIdRef.current = commentCursorId;
  // The active overlay route's comment list + a route-aware remove handler, plus
  // whether ANY full-page overlay route is up. All assigned below once the route
  // (`detailItem` / `meetingItem` / `wikiPage`) is derived; declared here so the
  // dispatcher / visibility helpers can read them via a stable ref.
  const commentsRef = useRef<CommentEntry[]>([]);
  const removeActiveCommentRef = useRef<(id: string) => void>(() => {});
  const commentsReadOnlyRef = useRef(false);
  // Whether the active route is a comment-bearing surface (item detail / meeting /
  // wiki) — drives `commentsVisible()` and the region auto-switch effect.
  const commentSurfaceRef = useRef(false);
  const overlayRouteRef = useRef(false);
  const prevCommentOrderRef = useRef<string[]>([]);
  // The timeline as rendered / navigated: user notes only when system messages
  // are toggled off (the Activity-header toggle). Drives the panes AND the
  // keyboard-cursor refs/order below, so hidden lines are unreachable.
  const visibleTimeline = useMemo(
    () =>
      showSystemMessages
        ? timeline
        : timeline.filter((en) => en.kind !== "system"),
    [timeline, showSystemMessages],
  );
  const timelineRef = useRef<LogEntry[]>(visibleTimeline);
  timelineRef.current = visibleTimeline;
  const subPaneCollapsedRef = useRef(subPaneCollapsed);
  subPaneCollapsedRef.current = subPaneCollapsed;
  const meetingsVisibleRef = useRef(meetingsVisible);
  meetingsVisibleRef.current = meetingsVisible;
  const settingsOpenRef = useRef(settingsOpen);
  settingsOpenRef.current = settingsOpen;
  // The help overlay traps Tab itself (PLAN-KEYBOARD §5.4), so pane cycling must
  // stand down while it's open — read live by `cyclePane` in the capture phase.
  const showHelpRef = useRef(showHelp);
  showHelpRef.current = showHelp;
  const boardCursorOrderRef = useRef<string[]>([]);
  const prevTimelineOrderRef = useRef<string[]>([]);
  const prevMeetingOrderRef = useRef<string[]>([]);
  const kanbanGridIdsRef = useRef<string[][]>([]);
  const kanbanRowMemoRef = useRef(0);

  // Load the archived index when the Archived view opens (Phase 6). Re-runs on
  // toggling into the view; restore/EOD update the rows alongside their refresh.
  useEffect(() => {
    if (archived) void refreshArchived();
  }, [archived, refreshArchived]);

  // When the detail route points at an item not in `items`, it is an archived
  // item — fetch its full content from the file tree (read-only DetailPage).
  // Cleared otherwise so a stale archived detail never lingers.
  useEffect(() => {
    if (!detailId || items.some((x) => x.id === detailId)) {
      setArchivedDetail(null);
      return;
    }
    let alive = true;
    store
      .getArchived(detailId)
      .then((it) => {
        if (alive) setArchivedDetail(it);
      })
      .catch((err) =>
        console.error("Todaily: archived detail load failed", err),
      );
    return () => {
      alive = false;
    };
  }, [detailId, items]);

  // Load the standalone Wiki page for the active `#/wiki/:name` route (SPEC
  // §6.7). A page that doesn't exist yet resolves to `null` — the editor opens
  // empty and `saveWiki` creates it on first edit (Obsidian-style).
  useEffect(() => {
    if (!wikiName) {
      setWikiPage(null);
      setWikiLoading(false);
      return;
    }
    let alive = true;
    setWikiLoading(true);
    store
      .getWiki(wikiName)
      .then((page) => {
        if (!alive) return;
        setWikiPage(page);
        setWikiLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: wiki load failed", err);
        setWikiLoading(false);
        notify("Failed to load the wiki page.", "error");
      });
    return () => {
      alive = false;
    };
  }, [wikiName, notify]);

  // Load cross-cutting tag-search results for the active `#/tag/:name` route
  // (SPEC §6.8). Re-runs whenever the tag changes; cleared when the route leaves
  // so a stale result never flashes on the next open.
  useEffect(() => {
    if (!tagName) {
      setTagResult(null);
      setTagLoading(false);
      return;
    }
    let alive = true;
    setTagLoading(true);
    store
      .searchTag(tagName)
      .then((res) => {
        if (!alive) return;
        setTagResult(res);
        setTagLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: tag search failed", err);
        setTagLoading(false);
        notify("Failed to search the tag.", "error");
      });
    return () => {
      alive = false;
    };
  }, [tagName, notify]);

  // Load the Tags index when its mode becomes visible (SPEC §6.8). Re-runs when
  // returning from a tag search page, so newly-added tags show up.
  useEffect(() => {
    if (!tagsIndexVisible) return;
    let alive = true;
    setTagListLoading(true);
    store
      .listTags()
      .then((rows) => {
        if (!alive) return;
        setTagList(rows);
        setTagListLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: tag list load failed", err);
        setTagListLoading(false);
        notify("Failed to load the tag list.", "error");
      });
    return () => {
      alive = false;
    };
  }, [tagsIndexVisible, notify]);

  // Re-pull the Wiki index (cheap names + mtime scan). Used by the index load
  // effect and after a create/delete from the list.
  const refreshWikiList = useCallback(
    () =>
      store
        .listWiki()
        .then(setWikiList)
        .catch((err) => console.error("Todaily: wiki list load failed", err)),
    [],
  );

  // Load the Wiki index when its mode becomes visible (SPEC §6.7). Re-runs when
  // returning from a wiki page (so a just-created page shows up); create/delete
  // also refresh the rows alongside their action.
  useEffect(() => {
    if (!wikiListVisible) return;
    let alive = true;
    setWikiListLoading(true);
    store
      .listWiki()
      .then((rows) => {
        if (!alive) return;
        setWikiList(rows);
        setWikiListLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: wiki list load failed", err);
        setWikiListLoading(false);
        notify("Failed to load the wiki list.", "error");
      });
    return () => {
      alive = false;
    };
  }, [wikiListVisible, notify]);

  // Load settings once on mount so the Composer's send/newline assignment
  // (`enterToSend`) is known before the Settings modal is ever opened. The
  // modal-open effect below re-fetches to reflect external edits.
  useEffect(() => {
    let alive = true;
    store.getSettings().then((s) => {
      if (alive) setSettings(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Load settings when the modal opens (Phase 5.1). Re-fetched on each open so
  // the dialog reflects an externally edited `settings.json`.
  useEffect(() => {
    if (!settingsOpen) return;
    let alive = true;
    setSettingsLoading(true);
    store
      .getSettings()
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        setSettingsLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: settings load failed", err);
        setSettingsLoading(false);
        notify("Failed to load settings.", "error");
      });
    return () => {
      alive = false;
    };
  }, [settingsOpen, notify]);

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
    [notify, refreshTimeline],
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
    [notify, refreshWikiList, refreshTimeline],
  );

  // Persist a daily-notes edit (PLAN-DAILY-NOTES Phase 4). Optimistic like
  // `saveWiki`: the editor already holds the latest body (this onChange is
  // debounced by the editor), so set it locally and round-trip to the store,
  // surfacing a toast on failure. Day-scoped — end-of-day clears it via refresh.
  const saveDailyNotes = useCallback(
    (body: string) => {
      setDailyNotes(body);
      store.saveDailyNotes(body).catch((err) => {
        console.error("Todaily: daily notes save failed", err);
        notify("Could not save the daily notes.", "error");
      });
    },
    [notify],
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

  // Mutators -----------------------------------------------------------------
  // Optimistic write (SPEC §4.4): apply to local state immediately, send the
  // change to the store, then reconcile with the authoritative TaskItem it returns
  // (the store owns timestamps). Roll the one record back if the write fails.
  const patch = useCallback(
    (id: string, change: Partial<TaskItem>) => {
      const prevItem = itemsRef.current.find((x) => x.id === id);
      if (!prevItem) return;
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, ...change } : it)),
      );
      store
        .update(id, change)
        .then((authoritative) => {
          setItems((prev) =>
            prev.map((it) => (it.id === id ? authoritative : it)),
          );
          // A status→done or horizon→archived change surfaces as a curated
          // system message, so re-sync the timeline (SPEC §3.5 / §5.10).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: update failed — rolling back", err);
          setItems((prev) => prev.map((it) => (it.id === id ? prevItem : it)));
          notify("Change failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  const changeStatus = useCallback(
    (id: string, status: Status) => patch(id, { status }),
    [patch],
  );

  const changeHorizon = useCallback(
    (id: string, h: Horizon) => {
      const item = itemsRef.current.find((x) => x.id === id);
      patch(id, { horizon: h });
      // A parent's horizon change carries along any sub-items that shared its
      // old horizon, so a project and its same-scheduled subtasks stay together
      // (SPEC §3.4). Subtasks deliberately placed on a different horizon stay put.
      if (item) {
        for (const child of itemsRef.current) {
          if (child.parentId === id && child.horizon === item.horizon) {
            patch(child.id, { horizon: h });
          }
        }
      }
    },
    [patch],
  );

  // Promote a subtask to a top-level item (SPEC §3.4): clear its `parentId`.
  // status/horizon are already independent of the parent, so detaching is all
  // it takes; the store logs an `item.promoted` milestone (events.ts).
  const promoteItem = useCallback(
    (id: string) => patch(id, { parentId: null }),
    [patch],
  );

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
    [detailId, refresh, notify, refreshArchived],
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
    setSubPaneCollapsed(false);
    try {
      localStorage.setItem("todaily.subPaneCollapsed", "false");
    } catch {
      // ignore persistence failures
    }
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
  }, [refresh, refreshArchived, notify, subPaneResize.setSize]);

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
  }, [notify]);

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
    [notify],
  );

  const changeSize = useCallback(
    (id: string, size: Size) => patch(id, { size }),
    [patch],
  );

  const addTag = useCallback(
    (id: string, tag: string) => {
      const it = items.find((x) => x.id === id);
      if (it && !it.tags.includes(tag)) patch(id, { tags: [...it.tags, tag] });
    },
    [items, patch],
  );

  const removeTag = useCallback(
    (id: string, tag: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { tags: it.tags.filter((t) => t !== tag) });
    },
    [items, patch],
  );

  const changeDescription = useCallback(
    (id: string, description: string) => patch(id, { description }),
    [patch],
  );

  const changeNotes = useCallback(
    (id: string, notes: string) => patch(id, { notes }),
    [patch],
  );

  const addComment = useCallback(
    (id: string, body: string) => {
      const it = items.find((x) => x.id === id);
      if (!it) return;
      // Comments are embedded objects the store treats opaquely (its diff only
      // tracks scalar item fields), so the renderer mints their id + timestamp.
      const comment = {
        id: newString(),
        body,
        createdAt: new Date().toISOString(),
      };
      patch(id, { comments: [...it.comments, comment] });
    },
    [items, patch],
  );

  const removeComment = useCallback(
    (id: string, commentId: string) => {
      const it = items.find((x) => x.id === id);
      if (it)
        patch(id, { comments: it.comments.filter((c) => c.id !== commentId) });
    },
    [items, patch],
  );

  const toggleStar = useCallback(
    (id: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { starred: !it.starred });
    },
    [items, patch],
  );

  const toggleDone = useCallback(
    (id: string) => {
      const it = items.find((x) => x.id === id);
      if (it) patch(id, { status: it.status === "done" ? "inbox" : "done" });
    },
    [items, patch],
  );

  const renameItem = useCallback(
    (id: string, title: string) => patch(id, { title }),
    [patch],
  );

  // Meetings (right-pane Meetings list) -------------------------------------
  // Append new meetings from the popover draft. Not optimistic — the store mints
  // ids — so reconcile with the authoritative list it returns.
  const addMeetingsList = useCallback(
    (titles: string[]) => {
      if (titles.length === 0) return;
      store
        .addMeetings(titles)
        .then(setMeetings)
        .catch((err) => {
          console.error("Todaily: add meetings failed", err);
          notify("Could not add meetings.", "error");
        });
    },
    [notify],
  );

  // Optimistic meeting field write (mirrors `patch` for items): apply locally,
  // send to the store, reconcile with the authoritative MeetingItem, roll back on
  // failure.
  const patchMeeting = useCallback(
    (id: string, change: Partial<MeetingItem>) => {
      const prev = meetingsRef.current.find((m) => m.id === id);
      if (!prev) return;
      setMeetings((ms) =>
        ms.map((m) => (m.id === id ? { ...m, ...change } : m)),
      );
      store
        .updateMeeting(id, change)
        .then((authoritative) => {
          setMeetings((ms) => ms.map((m) => (m.id === id ? authoritative : m)));
          // A done-toggle surfaces as a "Completed meeting" system message, so
          // re-sync the timeline (cheap; mirrors item `patch`).
          void refreshTimeline();
        })
        .catch((err) => {
          console.error("Todaily: meeting update failed — rolling back", err);
          setMeetings((ms) => ms.map((m) => (m.id === id ? prev : m)));
          notify("Change failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  const changeMeetingNotes = useCallback(
    (id: string, notes: string) => patchMeeting(id, { notes }),
    [patchMeeting],
  );

  const addMeetingTag = useCallback(
    (id: string, tag: string) => {
      const m = meetingsRef.current.find((x) => x.id === id);
      const tags = m?.tags ?? [];
      if (m && !tags.includes(tag)) patchMeeting(id, { tags: [...tags, tag] });
    },
    [patchMeeting],
  );

  const removeMeetingTag = useCallback(
    (id: string, tag: string) => {
      const m = meetingsRef.current.find((x) => x.id === id);
      if (m)
        patchMeeting(id, { tags: (m.tags ?? []).filter((t) => t !== tag) });
    },
    [patchMeeting],
  );

  const addMeetingComment = useCallback(
    (id: string, body: string) => {
      const m = meetingsRef.current.find((x) => x.id === id);
      if (!m) return;
      // Comments are embedded objects (the store mints item ids; meetings reuse
      // the shape), so the renderer mints their id + timestamp like item comments.
      const comment = {
        id: newString(),
        body,
        createdAt: new Date().toISOString(),
      };
      patchMeeting(id, { comments: [...m.comments, comment] });
    },
    [patchMeeting],
  );

  const removeMeetingComment = useCallback(
    (id: string, commentId: string) => {
      const m = meetingsRef.current.find((x) => x.id === id);
      if (m)
        patchMeeting(id, {
          comments: m.comments.filter((c) => c.id !== commentId),
        });
    },
    [patchMeeting],
  );

  const toggleMeetingDone = useCallback(
    (id: string) => {
      const m = meetingsRef.current.find((x) => x.id === id);
      if (m) patchMeeting(id, { done: !m.done });
    },
    [patchMeeting],
  );

  const renameMeeting = useCallback(
    (id: string, title: string) => patchMeeting(id, { title }),
    [patchMeeting],
  );

  // Delete a meeting (optimistic, like `deleteItem`): drop it locally, remove it
  // through the store, roll back on failure. If we were viewing its notes page,
  // leave it.
  const deleteMeeting = useCallback(
    (id: string) => {
      const snapshot = meetingsRef.current;
      setMeetings((ms) => ms.filter((m) => m.id !== id));
      store.removeMeeting(id).catch((err) => {
        console.error("Todaily: remove meeting failed — rolling back", err);
        setMeetings(snapshot);
        notify("Delete failed — reverted.", "error");
      });
    },
    [notify],
  );

  // Composer send pipeline (SPEC §5.10): parse the Markdown draft into TODO
  // item(s) and/or a note, then dispatch — `store.create` per parsed item (and
  // its sub-items, fixed to the Today horizon) and `store.appendLog` for the
  // top-level note. The store mints ids / timestamps (SPEC §4.1). A full refresh
  // afterward picks up the new items and the `created` system messages; the
  // consumed checkbox lines are *not* shown as note bubbles (§5.10).
  const onSend = useCallback(
    async (markdown: string) => {
      const parsed = parseMessage(markdown);
      try {
        for (const item of parsed.items) {
          const created = await store.create(
            draftOf({
              title: item.title,
              status: item.status,
              tags: item.tags,
              notes: item.notes,
            }),
          );
          for (const child of item.children) {
            await store.create(
              draftOf({
                title: child.title,
                status: child.status,
                tags: child.tags,
                description: child.description,
                parentId: created.id,
              }),
            );
          }
        }
        if (parsed.note) await store.appendLog(parsed.note);
        await refresh();
      } catch (err) {
        console.error("Todaily: send failed", err);
        notify("Could not send.", "error");
        await refresh();
      }
    },
    [refresh, notify],
  );

  // Composer TODO-capture mode: each send creates TODO item(s) instead of
  // logging a note (the bottom-left toggle in the Todo-board composer). Runs the
  // same `parseMessage` as `onSend` so `[ongoing]` / `- [ ]` still work, but the
  // top-level prose that `onSend` would log becomes a plain inbox item — nothing
  // here is a note. New items land on the current horizon, or Today on the
  // all-horizons board (which has no single selected horizon).
  const onAddTodo = useCallback(
    async (markdown: string) => {
      const targetHorizon: Horizon = view === "horizon" ? "today" : horizon;
      // Capture mode treats a bare "[doing] foo" as a task (no `- [ ]` needed).
      const parsed = parseMessage(markdown, { bareBracketTasks: true });
      try {
        for (const item of parsed.items) {
          const created = await store.create(
            draftOf({
              title: item.title,
              status: item.status,
              tags: item.tags,
              notes: item.notes,
              horizon: targetHorizon,
            }),
          );
          for (const child of item.children) {
            await store.create(
              draftOf({
                title: child.title,
                status: child.status,
                tags: child.tags,
                description: child.description,
                parentId: created.id,
                horizon: targetHorizon,
              }),
            );
          }
        }
        if (parsed.note) {
          await store.create(
            draftOf({
              title: parsed.note,
              status: "inbox",
              horizon: targetHorizon,
            }),
          );
        }
        await refresh();
      } catch (err) {
        console.error("Todaily: add todo failed", err);
        notify("Could not add task.", "error");
        await refresh();
      }
    },
    [view, horizon, refresh, notify],
  );

  // The id of the row in inline-edit mode (PLAN-KEYBOARD Phase A): set for a
  // freshly created item (quick-add) AND by the `Enter`/`e` keyboard rename, so
  // create-then-edit and key-then-edit share one App-owned path. ItemRow enters
  // edit mode when its id matches; on commit/cancel it calls back to clear this.
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const quickAdd = useCallback(async () => {
    try {
      const item = await store.create(
        draftOf({ title: "", status: "inbox", horizon }),
      );
      await refresh();
      // Create → inline edit → the cursor follows the new row, so a follow-up
      // single-key command (x / s / …) lands on it (PLAN-KEYBOARD §5.6).
      setEditingItemId(item.id);
      setCursorId(item.id);
    } catch (err) {
      console.error("Todaily: quick add failed", err);
      notify("Could not add item.", "error");
    }
  }, [horizon, refresh, notify]);

  // Add subitem(s) from the DetailPage (SPEC §3.4). The field reuses
  // `subitemDrafts` — a bare line is one inbox subitem, a `- [ ]` checklist is
  // bulk-added and flattened to one level. New subitems inherit the parent's
  // horizon (they belong to it, unlike Composer items which land on `today`).
  const addSubitem = useCallback(
    async (parentId: string, text: string) => {
      const drafts = subitemDrafts(text);
      if (drafts.length === 0) return;
      const horizon = items.find((x) => x.id === parentId)?.horizon ?? "today";
      try {
        for (const d of drafts) {
          await store.create(draftOf({ ...d, horizon, parentId }));
        }
        await refresh();
      } catch (err) {
        console.error("Todaily: add subitem failed", err);
        notify("Could not add subitem.", "error");
        await refresh();
      }
    },
    [items, refresh, notify],
  );

  // Quick-add a subitem from a top-level row's overflow menu (SPEC §3.4):
  // mirror `quickAdd` — create one empty inbox subitem (inheriting the parent's
  // horizon), expand the parent so it shows, and start it in inline edit mode.
  const quickAddSubitem = useCallback(
    async (parentId: string) => {
      const horizon = items.find((x) => x.id === parentId)?.horizon ?? "today";
      try {
        const item = await store.create(
          draftOf({ title: "", status: "inbox", horizon, parentId }),
        );
        await refresh();
        setExpanded((prev) => new Set(prev).add(parentId));
        setEditingItemId(item.id);
        setCursorId(item.id);
      } catch (err) {
        console.error("Todaily: add subitem failed", err);
        notify("Could not add subitem.", "error");
      }
    },
    [items, refresh, notify],
  );

  // Activity-log note edits (SPEC §5.10). `editLog`/`removeLog` only touch user
  // entries in the unified log, so only the timeline needs re-syncing.
  const editNote = useCallback(
    (id: string, body: string) => {
      store
        .editLog(id, body)
        .then(() => {
          void refreshTimeline();
          // Return focus to the composer (the single capture surface) so the
          // user keeps typing where new entries land.
          composerRef.current?.focus();
        })
        .catch((err) => {
          console.error("Todaily: edit note failed", err);
          notify("Could not edit note.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const removeNote = useCallback(
    (id: string) => {
      store
        .removeLog(id)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: delete note failed", err);
          notify("Could not delete note.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  // One-level thread replies on an activity-log note (SPEC §3.7). Each touches
  // only the parent user entry's `replies`, so only the timeline needs re-syncing.
  const addNoteReply = useCallback(
    (parentId: string, body: string) => {
      store
        .appendLogReply(parentId, body)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: add reply failed", err);
          notify("Could not add reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const editNoteReply = useCallback(
    (parentId: string, replyId: string, body: string) => {
      store
        .editLogReply(parentId, replyId, body)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: edit reply failed", err);
          notify("Could not edit reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  const removeNoteReply = useCallback(
    (parentId: string, replyId: string) => {
      store
        .removeLogReply(parentId, replyId)
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: delete reply failed", err);
          notify("Could not delete reply.", "error");
        });
    },
    [refreshTimeline, notify],
  );

  // Remove an item and any of its sub-todos.
  const deleteItem = useCallback(
    (id: string) => {
      const snapshot = itemsRef.current;
      setItems((prev) => prev.filter((x) => x.id !== id && x.parentId !== id));
      // The store cascades to sub-todos; the snapshot restores all of them.
      store
        .remove(id)
        // A delete surfaces as a curated `deleted` system message (§3.5).
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: remove failed — rolling back", err);
          setItems(snapshot);
          notify("Delete failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Reposition an item next to its new neighbors, optionally changing a field
  // (status for kanban, horizon for the horizon board). One minimal move.
  const repositionItem = useCallback(
    (
      id: string,
      change: Partial<TaskItem>,
      beforeId: string | null,
      afterId: string | null,
    ) => {
      const snapshot = itemsRef.current;
      const dragged = snapshot.find((x) => x.id === id);
      if (!dragged) return;
      const moved = { ...dragged, ...change };
      // A parent's horizon move on the board carries along any sub-items that
      // shared its old horizon, so a project and its same-scheduled subtasks
      // stay together (SPEC §3.4). Status drags (no horizon change) leave
      // children be, as do subtasks deliberately placed on another horizon.
      const cascadeHorizon =
        change.horizon !== undefined && change.horizon !== dragged.horizon
          ? change.horizon
          : null;
      const followers =
        cascadeHorizon !== null
          ? snapshot.filter(
              (x) => x.parentId === id && x.horizon === dragged.horizon,
            )
          : [];
      const followerIds = new Set(followers.map((x) => x.id));
      const rest = snapshot
        .filter((x) => x.id !== id)
        .map((x) =>
          followerIds.has(x.id)
            ? { ...x, horizon: cascadeHorizon as Horizon }
            : x,
        );
      let at: number;
      if (beforeId) at = rest.findIndex((x) => x.id === beforeId);
      else if (afterId) {
        const ai = rest.findIndex((x) => x.id === afterId);
        at = ai >= 0 ? ai + 1 : rest.length;
      } else at = rest.length;
      if (at < 0) at = rest.length;
      rest.splice(at, 0, moved);
      setItems(rest);

      // Persist as the field change (store.update) plus the new top-level order
      // (store.reorder); reconcile the moved item, roll everything back on
      // failure. A full id-order rewrite per drop is fine for one user (§5.3).
      const orderedIds = rest.filter((it) => !it.parentId).map((it) => it.id);
      const writes: Promise<unknown>[] = [store.reorder(orderedIds)];
      if (Object.keys(change).length > 0) {
        writes.push(
          store
            .update(id, change)
            .then((authoritative) =>
              setItems((prev) =>
                prev.map((it) => (it.id === id ? authoritative : it)),
              ),
            ),
        );
      }
      for (const child of followers) {
        writes.push(
          store
            .update(child.id, { horizon: cascadeHorizon as Horizon })
            .then((authoritative) =>
              setItems((prev) =>
                prev.map((it) => (it.id === child.id ? authoritative : it)),
              ),
            ),
        );
      }
      Promise.all(writes)
        // A drop into the `done` status or the `archived` horizon surfaces as a
        // curated system message (§3.5).
        .then(() => refreshTimeline())
        .catch((err) => {
          console.error("Todaily: move failed — rolling back", err);
          setItems(snapshot);
          notify("Move failed — reverted.", "error");
        });
    },
    [notify, refreshTimeline],
  );

  // Move a card to a new status, positioned next to its new neighbors.
  const moveCard = useCallback(
    (
      id: string,
      toStatus: Status,
      beforeId: string | null,
      afterId: string | null,
    ) => repositionItem(id, { status: toStatus }, beforeId, afterId),
    [repositionItem],
  );

  // Move a row to a new horizon (horizon board), positioned next to its
  // new neighbors.
  const moveHorizon = useCallback(
    (
      id: string,
      toHorizon: Horizon,
      beforeId: string | null,
      afterId: string | null,
    ) => repositionItem(id, { horizon: toHorizon }, beforeId, afterId),
    [repositionItem],
  );

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const reorder = useCallback(
    (dragId: string, targetId: string) => {
      const snapshot = itemsRef.current;
      const next = moveTopLevel(snapshot, dragId, targetId);
      setItems(next);
      const orderedIds = next.filter((it) => !it.parentId).map((it) => it.id);
      store.reorder(orderedIds).catch((err) => {
        console.error("Todaily: reorder failed — rolling back", err);
        setItems(snapshot);
        notify("Reorder failed — reverted.", "error");
      });
    },
    [notify],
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
      if (m === "todo" && railModeRef.current === "todo") {
        setBoardCollapsed((c) => !c);
        return;
      }
      selectMode(m);
    },
    [selectMode],
  );

  // Keyboard shortcuts (Layer 1 — modifier-based). The registry in
  // `lib/shortcuts.ts` maps keys to action ids; this dispatcher maps ids to the
  // existing handlers. Board actions first land on the Todo board (`selectMode`
  // leaves any overlay and closes Settings) so the key has a visible result.
  const focusComposer = useCallback(() => {
    // Mirror the hotkey path: reveal the Sub pane, then focus once it renders.
    setSubPaneCollapsed(false);
    setPendingComposerFocus(true);
  }, []);

  const newMeeting = useCallback(() => {
    setMeetingsVisible(true);
    try {
      localStorage.setItem("todaily.meetingsVisible", "true");
    } catch {
      // ignore persistence failures
    }
    setMeetingRegisterSignal((s) => s + 1);
  }, []);

  // ⌘[ / ⌘] step through the board's four planning views in order: the three
  // horizons plus the all-horizons board as the last position (⌘0 jumps there
  // directly). Wraps around. The current position is the horizon, or the
  // all-board when the horizon view is up.
  const cycleHorizon = useCallback(
    (dir: 1 | -1) => {
      const horizons: Horizon[] = ["today", "week", "someday"];
      // 0..2 → horizons, 3 → all-horizons board.
      const at =
        viewRef.current === "horizon"
          ? 3
          : Math.max(0, horizons.indexOf(horizonRef.current));
      const next = (at + dir + 4) % 4;
      selectMode("todo");
      if (next === 3) changeView("horizon");
      else selectHorizon(horizons[next]);
    },
    [selectMode, selectHorizon, changeView],
  );

  const runShortcut = useCallback(
    (id: string) => {
      switch (id) {
        case ShortcutId.ModeTodo:
          selectMode("todo");
          break;
        case ShortcutId.ModeNotes:
          selectMode("notes");
          break;
        case ShortcutId.ModeWiki:
          selectMode("wiki");
          break;
        case ShortcutId.ModeTags:
          selectMode("tags");
          break;
        case ShortcutId.HorizonAll:
          selectMode("todo");
          changeView("horizon");
          break;
        case ShortcutId.HorizonPrev:
          cycleHorizon(-1);
          break;
        case ShortcutId.HorizonNext:
          cycleHorizon(1);
          break;
        case ShortcutId.ViewToggle: {
          selectMode("todo");
          // From the all-horizons board, flip relative to the last list/kanban
          // choice; otherwise just swap list ↔ kanban.
          const v = viewRef.current;
          const base = v === "horizon" ? lastBoardView.current : v;
          changeView(base === "kanban" ? "list" : "kanban");
          break;
        }
        case ShortcutId.BoardToggle:
          // Already on the Todo board → toggle it; elsewhere → come back to it
          // shown (matches re-clicking the Rail's Todo button).
          if (railModeRef.current === "todo") {
            setBoardCollapsed((c) => !c);
          } else {
            selectMode("todo");
            setBoardCollapsed(false);
          }
          break;
        case ShortcutId.FocusModeToggle:
          toggleBottom();
          break;
        case ShortcutId.MeetingsToggle:
          toggleMeetings();
          break;
        case ShortcutId.ComposerFocus:
          focusComposer();
          break;
        case ShortcutId.ItemNew:
          selectMode("todo");
          changeView("list"); // quick-add opens an inline editor in the list
          void quickAdd();
          break;
        case ShortcutId.MeetingNew:
          newMeeting();
          break;
        case ShortcutId.WikiNew:
          newWikiPage();
          break;
        case ShortcutId.ArchivedToggle:
          selectMode("todo");
          setArchived((a) => !a);
          break;
        case ShortcutId.StarToggle:
          selectMode("todo");
          setFilters((f) => ({ ...f, starredOnly: !f.starredOnly }));
          break;
        case ShortcutId.SettingsOpen:
          openSettings();
          break;
        case ShortcutId.EndOfDay:
          if (
            window.confirm(
              "End of day: export the activity log, clear it, and archive done items?",
            )
          ) {
            endOfDay();
          }
          break;
        case ShortcutId.HelpToggle:
          setShowHelp((s) => !s);
          break;
      }
    },
    [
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
    ],
  );

  // Escape → close the topmost overlay (help → settings → a detail/wiki/meeting/
  // tag route), then "blur" the focused pane: hide its underline + cursor ring
  // while RETAINING which pane / cursor was focused, so a follow-up Tab un-hides
  // and moves on (requirement 2). Returns true when it consumed the key so the
  // hook can preventDefault.
  const handleBack = useCallback((): boolean => {
    if (showHelp) {
      setShowHelp(false);
      return true;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return true;
    }
    if (detailId || wikiName || meetingId || tagName) {
      backToBoard();
      return true;
    }
    // Nothing open: blur the focused pane (dim the cue, keep the position). Also
    // release any focused native control so its ring / caret truly disappears.
    if (!paneFocusHidden) {
      setPaneFocusHidden(true);
      const a = document.activeElement as HTMLElement | null;
      if (
        a &&
        (a.isContentEditable ||
          a.tagName === "INPUT" ||
          a.tagName === "TEXTAREA")
      )
        a.blur();
      return true;
    }
    return false; // already blurred → let Escape pass through
  }, [
    showHelp,
    settingsOpen,
    detailId,
    wikiName,
    meetingId,
    tagName,
    backToBoard,
    paneFocusHidden,
  ]);

  // Layer-2 dispatcher (PLAN-KEYBOARD Phase A): unmodified single-key commands
  // acting on the board cursor. The hook calls this only outside text fields and
  // without ⌘/Ctrl/Alt; it reads live board state through refs and routes to the
  // same handlers Layer 1 uses (App stays the only mutation owner). Returns true
  // when it consumed the key so the hook can `preventDefault`.
  // Open the cursor row's status menu (`s`) or horizon submenu (`v`) from the
  // keyboard (PLAN-KEYBOARD Phase B): bump the signal counter so the targeted
  // control edge-detects it and opens in roving mode. Reads the live cursor id.
  const openCursorMenu = useCallback((kind: "status" | "horizon") => {
    const id = cursorIdRef.current;
    if (!id) return;
    setMenuSignal((prev) => ({ id, kind, n: (prev?.n ?? 0) + 1 }));
  }, []);

  // The single entry point for "this pane is now focused": set the active region
  // and clear the blurred state so the underline re-appears. It does NOT arm the
  // cursor ring — keyboard paths (Tab / arrow) turn that on explicitly, pointer
  // paths leave it off. Every focus-acquiring path routes through here so the
  // un-hiding lives in one place.
  const enterPane = useCallback((r: Region) => {
    setRegion(r);
    setPaneFocusHidden(false);
  }, []);

  // Pointer-driven cursor moves (PLAN-KEYBOARD Phase C): clicking a board item
  // records where the click landed (so the first ↑/↓ reveals the cursor there)
  // AND makes the board the active region — but leaves the ring OFF, since a
  // click focuses the pane, not the item cursor. Passed down as `onCursorTo`.
  // (Hover no longer moves the cursor; Timeline/Meeting panes have no pointer
  // cursor move.)
  const cursorToBoard = useCallback(
    (id: string) => {
      setCursorId(id);
      enterPane("board");
      setCursorVisible(false);
    },
    [enterPane],
  );

  // Which panes are currently on screen + cursor-navigable (read live via refs).
  // Board: Todo mode, List/Kanban, not Archived/collapsed. Timeline: the activity
  // log is shown and expanded (Todo with a non-maximized board, or Notes).
  // Meetings: the pane is visible (it survives overlay routes, unlike the others).
  const boardVisible = useCallback(
    () =>
      !overlayRouteRef.current &&
      railModeRef.current === "todo" &&
      !boardCollapsedRef.current &&
      !archivedRef.current &&
      (viewRef.current === "list" || viewRef.current === "kanban"),
    [],
  );
  const timelineVisible = useCallback(() => {
    // A full-page overlay route (detail / wiki / meeting / tag) replaces the
    // board + activity log in `<main>`, so neither is navigable there.
    if (overlayRouteRef.current) return false;
    if (subPaneCollapsedRef.current) return false;
    const rm = railModeRef.current;
    if (rm === "notes") return true;
    if (rm === "todo") {
      const maximized =
        (viewRef.current !== "list" || archivedRef.current) &&
        !boardCollapsedRef.current;
      return !maximized;
    }
    return false;
  }, []);
  const meetingsRegionVisible = useCallback(
    () => meetingsVisibleRef.current && !settingsOpenRef.current,
    [],
  );
  // The composer joins the Tab cycle as a focus target whenever the Sub pane is
  // expanded: the activity-log composer in Todo / Notes modes (it stays exposed
  // even in a maximized Kanban lens, unlike the timeline), OR the page's comment
  // composer on a comment-bearing overlay route (item detail / meeting / wiki).
  const composerVisible = useCallback(
    () =>
      !subPaneCollapsedRef.current &&
      (overlayRouteRef.current
        ? commentSurfaceRef.current
        : railModeRef.current === "todo" || railModeRef.current === "notes"),
    [],
  );
  // Comments region: visible on a comment-bearing overlay route (item detail /
  // meeting / wiki) whenever the Comments pane is expanded.
  const commentsVisible = useCallback(
    () => commentSurfaceRef.current && !subPaneCollapsedRef.current,
    [],
  );
  // The overlay-route Main pane (Task detail / Wiki / Meeting / Tag page body) is
  // on screen whenever any overlay route is up and Settings isn't covering it.
  const mainOverlayVisible = useCallback(
    () => overlayRouteRef.current && !settingsOpenRef.current,
    [],
  );
  const regionVisible = useCallback(
    (r: Region) =>
      r === "board"
        ? boardVisible()
        : r === "main"
          ? mainOverlayVisible()
          : r === "timeline"
            ? timelineVisible()
            : r === "composer"
              ? composerVisible()
              : r === "comments"
                ? commentsVisible()
                : meetingsRegionVisible(),
    [
      boardVisible,
      mainOverlayVisible,
      timelineVisible,
      composerVisible,
      commentsVisible,
      meetingsRegionVisible,
    ],
  );

  // Is the caret inside a list item of the focused editor? Tab there means
  // indent / outdent (Lexical owns it), so pane cycling must stand down — the
  // one Tab exception the user asked to preserve for Markdown lists.
  const caretInListItem = useCallback((): boolean => {
    const active = document.activeElement as HTMLElement | null;
    if (!active?.isContentEditable) return false;
    let node = window.getSelection()?.anchorNode ?? null;
    while (node && node !== active) {
      if (node instanceof HTMLElement && node.tagName === "LI") return true;
      node = node.parentNode;
    }
    return false;
  }, []);

  // The overlay-route Main pane's own focusable controls, in DOM order (Task
  // detail / Wiki / Meeting page body). Used for intra-pane Tab traversal: walk
  // these with Tab / Shift+Tab, stepping out to the adjacent pane only at the
  // ends. The Comments / Composer panes are DOM descendants of `<main>` but are
  // their own Tab stops, so anything under a NESTED `[data-pane]` is excluded.
  const mainPaneTabbables = useCallback((): HTMLElement[] => {
    const root = document.querySelector<HTMLElement>('[data-pane="main"]');
    if (!root) return [];
    const sel =
      "a[href], button:not([disabled]), input:not([disabled]), " +
      "select:not([disabled]), textarea:not([disabled]), " +
      '[contenteditable="true"], [tabindex]';
    return Array.from(root.querySelectorAll<HTMLElement>(sel)).filter((el) => {
      // Skip controls living in a nested pane (Comments / Composer).
      if (el.closest("[data-pane]") !== root) return false;
      if (el.getAttribute("tabindex") === "-1") return false; // opted out
      if (el.getClientRects().length === 0) return false; // not rendered
      return true;
    });
  }, []);

  // Seed a region's cursor to its first (top) or last (bottom) stop. Used when
  // *crossing* into a pane by arrow, where we always land at the edge nearest
  // where we came from; the `main` / `composer` panes carry no synthetic cursor.
  const seedRegionCursor = useCallback((r: Region, end: "first" | "last") => {
    const pick = (ids: string[]) =>
      end === "first" ? ids[0] : ids[ids.length - 1];
    if (r === "board") {
      const id = pick(boardCursorOrderRef.current);
      if (id) setCursorId(id);
    } else if (r === "timeline") {
      const id = pick(flattenTimelineOrder(timelineRef.current));
      if (id) setTimelineCursorId(id);
    } else if (r === "meeting") {
      const id = pick(meetingsRef.current.map((m) => m.id));
      if (id) setMeetingCursorId(id);
    } else if (r === "comments") {
      const id = pick(commentsRef.current.map((c) => c.id));
      if (id) setCommentCursorId(id);
    }
  }, []);

  // Tab / Shift+Tab cycle the visible panes (PLAN-KEYBOARD Phase C). Runs in the
  // hook's capture phase, so it must release the focused editor (the composer is
  // auto-focused) — otherwise the next single key would type into it instead of
  // acting on the cursor. Stands down (returns false → normal Tab) when there
  // are <2 panes to cycle, or when the caret is in a list item (let Tab indent).
  // Entering the composer focuses it; entering a cursor pane seeds its cursor.
  const cyclePane = useCallback(
    (dir: 1 | -1): boolean => {
      // A modal overlay owns Tab while it's up (it traps focus, §5.4) — let Tab
      // cycle within it, not across the panes behind it. (Settings already
      // hides every cursor pane, so only the help sheet needs guarding here.)
      if (showHelpRef.current || settingsOpenRef.current) return false;
      if (caretInListItem()) return false;
      // Intra-pane Tab on an overlay route: walk the Main pane's own focusables
      // in DOM order; only step OUT to the adjacent pane at the ends (falling
      // through to the cycle below). Runs in the capture phase, so Lexical's
      // TabIndentationPlugin never sees the Tab even in a non-list paragraph.
      if (overlayRouteRef.current && regionRef.current === "main") {
        const tabbables = mainPaneTabbables();
        if (tabbables.length > 0) {
          const active = document.activeElement as HTMLElement | null;
          const idx = active ? tabbables.indexOf(active) : -1;
          if (idx < 0) {
            // Focus isn't on a Main-pane control yet (e.g. arrow-crossed in,
            // leaving the body focused) — land on the first (Tab) / last
            // (Shift+Tab) control.
            tabbables[dir === 1 ? 0 : tabbables.length - 1].focus();
            return true;
          }
          const nextIdx = idx + dir;
          if (nextIdx >= 0 && nextIdx < tabbables.length) {
            tabbables[nextIdx].focus();
            return true;
          }
          // Stepped off the first / last control — fall through to the pane
          // cycle, which crosses into the adjacent pane.
        }
      }
      // Tab cycles the four logical panes (Main / Sub / Composer / Meeting) in
      // order; Main is `board` on the Todo route, `main` on an overlay route, and
      // Sub is `timeline` vs `comments` the same way.
      const order: Region[] = overlayRouteRef.current
        ? ["main", "comments", "composer", "meeting"]
        : ["board", "timeline", "composer", "meeting"];
      const visible = order.filter(regionVisible);
      if (visible.length < 2) return false;
      const idx = visible.indexOf(regionRef.current);
      const base = idx < 0 ? (dir === 1 ? visible.length - 1 : 0) : idx;
      const next = visible[(base + dir + visible.length) % visible.length];
      // Release the editor so subsequent single-key commands reach the cursor.
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      )
        active.blur();
      // A bare Tab when blurred (post-Esc) un-hides AND advances one pane.
      enterPane(next);
      setCursorVisible(true); // Tab into a pane shows (and seeds) its cursor ring
      if (next === "composer") {
        focusComposer();
      } else if (next === "board" && !cursorIdRef.current) {
        const first = boardCursorOrderRef.current[0];
        if (first) setCursorId(first);
      } else if (next === "timeline" && !timelineCursorIdRef.current) {
        const first = timelineRef.current[0]?.id;
        if (first) setTimelineCursorId(first);
      } else if (next === "meeting" && !meetingCursorIdRef.current) {
        const first = meetingsRef.current[0]?.id;
        if (first) setMeetingCursorId(first);
      } else if (next === "comments" && !commentCursorIdRef.current) {
        // Seed the newest comment (bottom of the list, nearest the composer).
        const cs = commentsRef.current;
        const last = cs[cs.length - 1]?.id;
        if (last) setCommentCursorId(last);
      } else if (next === "main") {
        // `main` has no synthetic cursor — Tab into it lands directly on its
        // first (Tab) / last (Shift+Tab) own control so intra-pane traversal
        // flows from there. No control → just the underline (the editor was
        // blurred above, so an ↑/↓ crossing still takes effect).
        const tabbables = mainPaneTabbables();
        const target = tabbables[dir === 1 ? 0 : tabbables.length - 1];
        if (target) target.focus();
      }
      return true;
    },
    [
      regionVisible,
      caretInListItem,
      mainPaneTabbables,
      enterPane,
      focusComposer,
    ],
  );

  // Move keyboard focus to the pane above / below the current one in the vertical
  // center column (Main ↔ Sub ↔ Composer) — `dir` +1 down / -1 up (requirement
  // 5). The Meeting pane is to the SIDE and the Kanban grid is 2-D, so neither
  // joins this crossing (they clamp; Tab still reaches the Meeting pane). Seeds
  // the entered pane's cursor at the edge nearest where we came from: crossing
  // down lands on its first (top) stop, crossing up on its last (bottom).
  const crossPane = useCallback(
    (dir: 1 | -1): boolean => {
      const vertical: Region[] = overlayRouteRef.current
        ? ["main", "comments", "composer"]
        : ["board", "timeline", "composer"];
      const visible = vertical.filter(regionVisible);
      const i = visible.indexOf(regionRef.current);
      if (i < 0) return false;
      const next = visible[i + dir];
      if (!next) return false; // clamp at the top / bottom of the stack
      // Release any focused editor so single keys reach the entered pane's cursor.
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      )
        active.blur();
      enterPane(next);
      setCursorVisible(true); // arrow-crossing seeds + shows the entered ring
      if (next === "composer") focusComposer();
      else seedRegionCursor(next, dir === 1 ? "first" : "last");
      return true;
    },
    [regionVisible, enterPane, focusComposer, seedRegionCursor],
  );

  // The composer's "↑ at the first line" exit (PLAN-KEYBOARD feedback): cross up
  // out of the composer into the Sub pane (timeline / comments) — landing on its
  // bottom stop — or the Main pane when the Sub pane is empty. Delegates to
  // `crossPane`. The Composer has already blurred itself, so focus is on the body
  // and the keys take effect. Used for both the activity and comment composers.
  const composerArrowUp = useCallback(() => {
    crossPane(-1);
  }, [crossPane]);

  // Focus entering any composer (the activity-log one or a page's comment one),
  // by mouse or keyboard, makes the composer the active region so the cursor pane
  // it left (board / timeline / comments) drops its highlight — the ring tracks
  // where the keyboard actually is.
  const composerFocused = useCallback(() => {
    enterPane("composer");
  }, [enterPane]);

  // Layer-2 dispatcher (PLAN-KEYBOARD Phases A–C): unmodified single-key commands
  // acting on the active region's cursor. The hook calls this only outside text
  // fields and without ⌘/Ctrl/Alt; it reads live state through refs and routes to
  // the same handlers Layer 1 uses (App stays the only mutation owner). Returns
  // true when it consumed the key so the hook can `preventDefault`. (Tab pane
  // cycling is handled separately via `cyclePane` in the hook's capture phase.)
  const handleItemKey = useCallback(
    (e: KeyboardEvent): boolean => {
      // Normalize like the registry: single chars lower-cased, named keys kept.
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

      // Settings fully owns the keyboard while open (it hides the cursor panes
      // and traps Tab) — return false so its own buttons keep normal Enter/Space
      // activation and no cursor command leaks to the panes behind it.
      if (settingsOpenRef.current) return false;
      // Bare `?` toggles the cheat sheet from anywhere outside a text field
      // (PLAN-KEYBOARD §5.3) — the single-key companion to ⌘?; it also closes the
      // sheet from within. Region-agnostic, handled before the per-region branches.
      if (key === "?") {
        setShowHelp((s) => !s);
        return true;
      }
      // With the help sheet open (focus trapped inside it), don't let any other
      // single key reach the cursored pane behind it.
      if (showHelpRef.current) return false;

      // First arrow after a mouse click (ring off) or after Esc (pane blurred):
      // restore the pane highlight AND arm the ring, revealing the active region's
      // retained cursor IN PLACE (no move). Only when there's a cursor to reveal;
      // otherwise fall through so the region handler seeds it to an end.
      if (
        (key === "ArrowUp" ||
          key === "ArrowDown" ||
          key === "ArrowLeft" ||
          key === "ArrowRight") &&
        (paneFocusHiddenRef.current || !cursorVisibleRef.current)
      ) {
        setPaneFocusHidden(false);
        setCursorVisible(true);
        const r = regionRef.current;
        const retained =
          r === "board"
            ? cursorIdRef.current
            : r === "timeline"
              ? timelineCursorIdRef.current
              : r === "meeting"
                ? meetingCursorIdRef.current
                : r === "comments"
                  ? commentCursorIdRef.current
                  : null;
        if (retained != null) return true; // reveal in place
      }

      // --- Composer region (focus is in the activity-log composer) ------------
      // Focus is in an editable element here, so the hook's gate keeps the
      // single-key commands out — nothing to dispatch (Tab is handled in the
      // capture phase, ↑-exit inside the Composer).
      if (regionRef.current === "composer") return false;

      // --- Main pane on an overlay route (Task detail / Wiki / Meeting page) ---
      // No synthetic cursor — native focus / clicks drive it. The only keyboard
      // command is the vertical crossing: ↓ drops into the Sub pane; ↑ clamps
      // (Main is the top of the stack). Fires only when focus is on the body
      // (the hook gate keeps these keys out of the page's editors / controls).
      if (regionRef.current === "main") {
        if (!mainOverlayVisible()) return false;
        if (key === "ArrowDown") {
          crossPane(1);
          return true;
        }
        if (key === "ArrowUp") return true; // clamp
        return false;
      }

      // --- Timeline region (activity-log entries) -----------------------------
      if (regionRef.current === "timeline") {
        if (!timelineVisible()) return false;
        const tl = timelineRef.current;
        // Notes + their replies, flattened so each reply is its own cursor stop.
        const ids = flattenTimelineOrder(tl);
        const cur = timelineCursorIdRef.current;
        if (key === "ArrowDown" || key === "ArrowUp") {
          const dir = key === "ArrowDown" ? 1 : -1;
          // At the bottom stop, ↓ crosses down into the Composer; at the top
          // stop, ↑ crosses up into the Main pane (board) — both through the
          // vertical pane stack. A no-op cross just clamps (key consumed).
          if (cur && dir === 1 && ids[ids.length - 1] === cur) {
            crossPane(1);
            return true;
          }
          if (cur && dir === -1 && ids[0] === cur) {
            crossPane(-1);
            return true;
          }
          const next = nextCursor(ids, cur, dir);
          if (next) setTimelineCursorId(next);
          return true;
        }
        if (!cur) return false;
        const entry = tl.find((en) => en.id === cur);
        if (entry) {
          // A note (or system line) is focused. Edit / delete apply to user
          // entries only; system lines hold the cursor (read / link follow) but
          // `e` and delete no-op on them (still consumed).
          switch (key) {
            case "e":
              if (entry.kind === "activity") setEditingLogId(cur);
              return true;
            case "#":
            case "Delete":
              if (
                entry.kind === "activity" &&
                window.confirm("Delete this note?")
              )
                removeNote(cur);
              return true;
            default:
              return false;
          }
        }
        // Otherwise the cursor is on a reply — find the note that owns it and
        // act on that reply (`e` edits inline, delete removes it). Reuses
        // `editingLogId` as the timeline's single keyboard-edit target (ids are
        // unique across notes and replies).
        const parent = tl.find(
          (en) =>
            en.kind === "activity" && en.replies?.some((r) => r.id === cur),
        );
        if (!parent) return false;
        switch (key) {
          case "e":
            setEditingLogId(cur);
            return true;
          case "#":
          case "Delete":
            if (window.confirm("Delete this reply?"))
              removeNoteReply(parent.id, cur);
            return true;
          default:
            return false;
        }
      }

      // --- Meetings region ----------------------------------------------------
      if (regionRef.current === "meeting") {
        if (!meetingsRegionVisible()) return false;
        const ms = meetingsRef.current;
        const cur = meetingCursorIdRef.current;
        if (key === "ArrowDown" || key === "ArrowUp") {
          const next = nextCursor(
            ms.map((m) => m.id),
            cur,
            key === "ArrowDown" ? 1 : -1,
          );
          if (next) setMeetingCursorId(next);
          return true;
        }
        if (!cur) return false;
        switch (key) {
          case "Enter":
          case "o":
            openMeeting(cur);
            return true;
          case "x":
            toggleMeetingDone(cur);
            return true;
          case "#":
          case "Delete": {
            const m = ms.find((x) => x.id === cur);
            if (m && window.confirm(`Delete "${m.title}"?`)) deleteMeeting(cur);
            return true;
          }
          default:
            return false;
        }
      }

      // --- Comments region (item detail / meeting / wiki Comments pane) ---------
      if (regionRef.current === "comments") {
        if (!commentsVisible()) return false;
        const cs = commentsRef.current;
        const ids = cs.map((c) => c.id);
        const cur = commentCursorIdRef.current;
        if (key === "ArrowDown" || key === "ArrowUp") {
          const dir = key === "ArrowDown" ? 1 : -1;
          // At the bottom stop, ↓ crosses down into the comment Composer; at the
          // top stop, ↑ crosses up into the Main pane (the detail / wiki / meeting
          // body). A no-op cross just clamps (key consumed).
          if (cur && dir === 1 && ids[ids.length - 1] === cur) {
            crossPane(1);
            return true;
          }
          if (cur && dir === -1 && ids[0] === cur) {
            crossPane(-1);
            return true;
          }
          const next = nextCursor(ids, cur, dir);
          if (next) setCommentCursorId(next);
          return true;
        }
        if (!cur) return false;
        // Comments expose only a delete (no inline edit); read-only routes
        // (archived item) consume the key but no-op.
        switch (key) {
          case "#":
          case "Delete":
            if (
              !commentsReadOnlyRef.current &&
              window.confirm("Delete this comment?")
            )
              removeActiveCommentRef.current(cur);
            return true;
          default:
            return false;
        }
      }

      // --- Board region -------------------------------------------------------
      if (!boardVisible()) return false;
      const cur = cursorIdRef.current;

      // Kanban is a 2-D grid: arrows navigate (with remembered vertical index),
      // Shift+arrows carry the card across status columns / reorder it in place
      // (design §8). The shared action keys (x / * / o / delete) still apply.
      if (viewRef.current === "kanban") {
        const grid = kanbanGridIdsRef.current;
        if (
          key === "ArrowDown" ||
          key === "ArrowUp" ||
          key === "ArrowLeft" ||
          key === "ArrowRight"
        ) {
          if (e.shiftKey) {
            if (!cur) return false;
            const pos = findKanbanPos(grid, cur);
            if (!pos) return false;
            if (key === "ArrowLeft" || key === "ArrowRight") {
              // Move the card to the previous / next status column (cursor
              // follows). Grid columns track STATUS_ORDER, so the column index
              // is the status index.
              const to = pos.col + (key === "ArrowRight" ? 1 : -1);
              if (to >= 0 && to < STATUS_ORDER.length)
                changeStatus(cur, STATUS_ORDER[to]);
            } else {
              // Reorder within the column: hop over the neighbor above / below.
              const colIds = grid[pos.col];
              const status = STATUS_ORDER[pos.col];
              if (key === "ArrowUp" && pos.row > 0)
                moveCard(cur, status, colIds[pos.row - 1], null);
              else if (key === "ArrowDown" && pos.row < colIds.length - 1)
                moveCard(cur, status, null, colIds[pos.row + 1]);
            }
            return true;
          }
          const dir =
            key === "ArrowDown"
              ? "down"
              : key === "ArrowUp"
                ? "up"
                : key === "ArrowLeft"
                  ? "left"
                  : "right";
          const moved = kanbanMove(grid, cur, dir, kanbanRowMemoRef.current);
          kanbanRowMemoRef.current = moved.row;
          if (moved.id) setCursorId(moved.id);
          return true;
        }
        // Card actions (no inline rename on a card — `e`/Enter open the detail).
        if (!cur) return false;
        switch (key) {
          case "x":
            toggleDone(cur);
            return true;
          case "*":
            toggleStar(cur);
            return true;
          case "o":
          case "e":
          case "Enter":
            openDetail(cur);
            return true;
          case "#":
          case "Delete": {
            const it = itemsRef.current.find((x) => x.id === cur);
            if (it && window.confirm(`Delete "${it.title}"?`)) deleteItem(cur);
            return true;
          }
          default:
            return false;
        }
      }

      // List view: roving over the visual row order, with the Phase A/B keys.
      const order = boardOrderRef.current;
      if (key === "ArrowDown" || key === "ArrowUp") {
        const dir = key === "ArrowDown" ? 1 : -1;
        // At the last row, ↓ crosses down into the Sub pane (timeline); ↑ at the
        // first row clamps — the board is the top of the vertical stack.
        if (cur && dir === 1 && order[order.length - 1] === cur) {
          crossPane(1);
          return true;
        }
        const next = nextCursor(order, cur, dir);
        if (next) setCursorId(next);
        return true;
      }
      if (!cur) return false;
      switch (key) {
        case "ArrowRight":
        case "ArrowLeft":
          // List: expand / collapse the subtree.
          toggleExpand(cur);
          return true;
        case "x":
          toggleDone(cur);
          return true;
        case "s":
          // Open the status menu on the cursor row (roving ↑↓ / Enter / Esc).
          openCursorMenu("status");
          return true;
        case "v":
          // Open the horizon submenu (in the kebab) on the cursor row.
          openCursorMenu("horizon");
          return true;
        case "*":
          toggleStar(cur);
          return true;
        case "o":
          openDetail(cur);
          return true;
        case "Enter":
          // Shift+Enter opens the detail page; bare Enter renames in place.
          if (e.shiftKey) openDetail(cur);
          else setEditingItemId(cur);
          return true;
        case "e":
          setEditingItemId(cur);
          return true;
        case "#":
        case "Delete": {
          const it = itemsRef.current.find((x) => x.id === cur);
          if (it && window.confirm(`Delete "${it.title}"?`)) deleteItem(cur);
          return true;
        }
        default:
          return false;
      }
    },
    [
      toggleExpand,
      toggleDone,
      toggleStar,
      openDetail,
      deleteItem,
      openCursorMenu,
      changeStatus,
      moveCard,
      removeNote,
      removeNoteReply,
      openMeeting,
      toggleMeetingDone,
      deleteMeeting,
      boardVisible,
      timelineVisible,
      meetingsRegionVisible,
      mainOverlayVisible,
      commentsVisible,
      crossPane,
    ],
  );

  useKeybindings({
    onAction: runShortcut,
    onBack: handleBack,
    onItemKey: handleItemKey,
    onPaneSwitch: cyclePane,
  });

  // Map a `data-pane` logical name (set on each pane container) to the keyboard
  // region it owns, route-aware: the Main pane is `board` on the Todo route but
  // `main` on an overlay route, and the Sub pane is `timeline` vs `comments` the
  // same way. The board's own rows route through `cursorToBoard` (which also
  // seeds the cursor), so `data-pane="main"` is only consulted on overlay routes.
  const paneToRegion = useCallback((pane: string | null): Region | null => {
    switch (pane) {
      case "main":
        return overlayRouteRef.current ? "main" : "board";
      case "sub":
        return overlayRouteRef.current ? "comments" : "timeline";
      case "composer":
        return "composer";
      case "meeting":
        return "meeting";
      default:
        return null;
    }
  }, []);

  // Focusing any native control inside a pane (Tab into it, or click), or just
  // clicking anywhere in a pane, makes that pane the active region (requirements
  // 3 & 4). One window-level `focusin` + one capture `mousedown` map the event
  // target up to its nearest `[data-pane]` container. `mousedown` (not click)
  // fires before focus churn and catches clicks on non-focusable pane whitespace.
  useEffect(() => {
    const toPane = (target: EventTarget | null): string | null => {
      const el = target as HTMLElement | null;
      return el?.closest?.("[data-pane]")?.getAttribute("data-pane") ?? null;
    };
    const onFocusIn = (e: FocusEvent) => {
      const r = paneToRegion(toPane(e.target));
      if (r) {
        enterPane(r);
        setCursorVisible(false); // focus the pane; arm the ring only on ↑/↓
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const r = paneToRegion(toPane(e.target));
      if (r) {
        enterPane(r);
        setCursorVisible(false);
      }
    };
    window.addEventListener("focusin", onFocusIn);
    window.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("mousedown", onMouseDown, true);
    };
  }, [paneToRegion, enterPane]);

  // Board data ---------------------------------------------------------------
  // The horizon board spans all horizons (that's the point — it's where you
  // move items between them) and shows only top-level rows. List / Kanban stay
  // scoped to the horizon picked in the toolbar.
  const boardItems = useMemo(
    () =>
      view === "horizon"
        ? applyFilters(
            // The all-horizons board spans active horizons only — archived
            // items live in their own view, never on a board. Subtasks are
            // top-level-equivalent rows here only when the user opts in.
            items.filter(
              (it) =>
                it.horizon !== "archived" &&
                (showHorizonSubtasks || !it.parentId),
            ),
            filters,
          )
        : applyFilters(byHorizon(items, horizon), filters),
    [items, horizon, filters, view, showHorizonSubtasks],
  );

  // List view rows (SPEC §3.4): top-level items carrying ALL children, plus
  // detached rows for cross-horizon subtasks (a Today subtask of a Someday
  // project shows on the Today tab with a breadcrumb). `byHorizon` alone would
  // float those as bare orphans.
  const boardNodes = useMemo(
    () => boardTree(applyFilters(items, filters), horizon),
    [items, filters, horizon],
  );

  // The List board's visual row order (PLAN-KEYBOARD Phase A) — the sequence the
  // keyboard cursor walks, matching exactly how `ListView` paints rows (incl.
  // expanded children). Mirrored into a ref for the keydown dispatcher.
  const boardOrder = useMemo(
    () => flattenListOrder(boardNodes, expanded),
    [boardNodes, expanded],
  );
  boardOrderRef.current = boardOrder;

  // The Kanban 2-D grid (PLAN-KEYBOARD Phase C): one id list per status column,
  // in `STATUS_ORDER`, over the current board's items — the structure the grid
  // cursor walks. Mirrored into a ref for the dispatcher.
  const kanbanGridIds = useMemo(
    () => kanbanColumns(boardItems).map((c) => c.items.map((it) => it.id)),
    [boardItems],
  );
  kanbanGridIdsRef.current = kanbanGridIds;

  // The board cursor's validity order: the List flatten, or the Kanban grid
  // flattened (column-major) — used to re-resolve the cursor when the board
  // changes and to seed it on Tab. Mirrored for the dispatcher.
  const boardCursorOrder = useMemo(
    () => (view === "kanban" ? kanbanGridIds.flat() : boardOrder),
    [view, kanbanGridIds, boardOrder],
  );
  boardCursorOrderRef.current = boardCursorOrder;

  // Keep the board cursor valid as the visible board changes (toggle done,
  // filter, delete, list↔kanban): keep it if it still exists, else fall back to
  // the entry now in its old slot — so it never points at a vanished card/row.
  useEffect(() => {
    setCursorId((cur) =>
      resolveCursor(boardCursorOrder, prevBoardOrderRef.current, cur),
    );
    prevBoardOrderRef.current = boardCursorOrder;
  }, [boardCursorOrder]);

  // Keep the Timeline / Meetings cursors valid as their lists change (sends,
  // edits, end-of-day clears) — same neighbor-fallback as the board cursor.
  const timelineOrder = useMemo(
    () => flattenTimelineOrder(visibleTimeline),
    [visibleTimeline],
  );
  useEffect(() => {
    setTimelineCursorId((cur) =>
      resolveCursor(timelineOrder, prevTimelineOrderRef.current, cur),
    );
    prevTimelineOrderRef.current = timelineOrder;
  }, [timelineOrder]);
  const meetingOrder = useMemo(() => meetings.map((m) => m.id), [meetings]);
  useEffect(() => {
    setMeetingCursorId((cur) =>
      resolveCursor(meetingOrder, prevMeetingOrderRef.current, cur),
    );
    prevMeetingOrderRef.current = meetingOrder;
  }, [meetingOrder]);

  // Scroll the cursored board entry into view after an arrow move (no-op when
  // already visible, e.g. the cursor following the pointer on hover). Covers
  // both List rows (`data-cursor-id`) and Kanban cards (`data-card-cursor-id`).
  useEffect(() => {
    if (cursorId == null) return;
    document
      .querySelector(
        `[data-cursor-id="${cursorId}"],[data-card-cursor-id="${cursorId}"]`,
      )
      ?.scrollIntoView({ block: "nearest" });
  }, [cursorId]);
  useEffect(() => {
    if (timelineCursorId == null) return;
    document
      .querySelector(`[data-log-cursor-id="${timelineCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [timelineCursorId]);
  useEffect(() => {
    if (meetingCursorId == null) return;
    document
      .querySelector(`[data-meeting-cursor-id="${meetingCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [meetingCursorId]);

  // Sub-todo counts (badge) and the children themselves (hover popover), both
  // from the full item set so filters don't skew them.
  const subStats = useMemo(() => childStats(items), [items]);
  const subItems = useMemo(() => childMap(items), [items]);

  // Per-horizon occupancy for the selector-button dot (empty / all-done / has
  // open), so the user can see at a glance which horizons hold work.
  const horizonStatus = useMemo(() => horizonOccupancy(items), [items]);

  // childId → parent item, for the Kanban child-card breadcrumb (the parent may
  // live on another horizon, so it isn't in the column's own item set).
  const parentById = useMemo(() => {
    const byId = new Map(items.map((it) => [it.id, it]));
    const m = new Map<string, TaskItem>();
    for (const it of items) {
      if (!it.parentId) continue;
      const parent = byId.get(it.parentId);
      if (parent) m.set(it.id, parent);
    }
    return m;
  }, [items]);

  // One-line board summary shown on the collapse handle (SPEC §5.10), scoped to
  // the currently selected lens: `{Horizon} ({done}/{all})` for a horizon board,
  // a bare `Horizon` label (no count) for the all-horizons Horizon view, and
  // `Archived (N)` (no done count) when the Archived lens is active.
  const boardSummary = useMemo(() => {
    if (archived) {
      return {
        label: HORIZON_LABEL.archived,
        done: null,
        all: archivedRefs.length,
      };
    }
    if (view === "horizon") {
      return { label: "Horizon", done: null, all: null };
    }
    const scoped = byHorizon(items, horizon);
    return {
      label: HORIZON_LABEL[horizon],
      done: scoped.filter((it) => it.status === "done").length,
      all: scoped.length,
    };
  }, [items, horizon, view, archived, archivedRefs]);

  // The detail item is an active item (from `items`) or, for an archived route,
  // the on-demand `archivedDetail` fetched from the file tree (read-only).
  const detailItem =
    items.find((x) => x.id === detailId) ??
    (archivedDetail?.id === detailId ? archivedDetail : null);

  // The meeting for the active `#/meeting/:id` route, from the day-scoped list.
  // `null` once it has left the list (end-of-day) — MeetingPage shows a notice.
  const meetingItem = meetings.find((m) => m.id === meetingId) ?? null;

  // Comments keyboard region (PLAN-COMMENT-CURSOR): the active overlay route's
  // comment list + a route-aware remove handler, mirrored into refs the
  // dispatcher reads. Reusing the existing per-surface remove paths keeps App the
  // only mutation owner. An archived item's detail is read-only, so its comments
  // can't be deleted (mirrors CommentLine hiding the button there).
  const activeComments: CommentEntry[] =
    detailId && detailItem
      ? detailItem.comments
      : meetingId && meetingItem
        ? meetingItem.comments
        : wikiName && wikiPage
          ? wikiPage.comments
          : [];
  commentsRef.current = activeComments;
  commentSurfaceRef.current = !!(
    (detailId && detailItem) ||
    (meetingId && meetingItem) ||
    wikiName
  );
  commentsReadOnlyRef.current = !!(
    detailId &&
    detailItem &&
    detailItem.horizon === "archived"
  );
  overlayRouteRef.current = !!(
    detailId ||
    wikiName ||
    meetingId ||
    tagName ||
    settingsOpen
  );
  removeActiveCommentRef.current = (commentId: string) => {
    if (detailId && detailItem) removeComment(detailItem.id, commentId);
    else if (meetingId && meetingItem)
      removeMeetingComment(meetingItem.id, commentId);
    else if (wikiName && wikiPage)
      persistWiki({
        ...wikiPage,
        comments: wikiPage.comments.filter((c) => c.id !== commentId),
      });
  };

  // Settle the active region on a route change: a comment-bearing overlay route
  // (item detail / meeting / wiki) lands on the Comments pane (its action surface,
  // Tab can still reach Main / Composer / Meeting); the comment-less Tag page
  // lands on its Main pane; leaving every overlay restores the board. The cursor
  // starts unset so the ring appears only once an arrow lands. Un-blur too, so a
  // freshly opened page never shows pre-dimmed (Esc-blurred) focus cues.
  useEffect(() => {
    if (detailId || meetingId || wikiName) setRegion("comments");
    else if (tagName) setRegion("main");
    else setRegion((r) => (r === "comments" || r === "main" ? "board" : r));
    setCommentCursorId(null);
    setPaneFocusHidden(false);
  }, [detailId, meetingId, wikiName, tagName]);

  // Keep the comment cursor valid as the active list changes (add / remove) —
  // same neighbor-fallback as the board / timeline / meeting cursors.
  const commentOrder = useMemo(
    () => activeComments.map((c) => c.id),
    [activeComments],
  );
  useEffect(() => {
    setCommentCursorId((cur) =>
      resolveCursor(commentOrder, prevCommentOrderRef.current, cur),
    );
    prevCommentOrderRef.current = commentOrder;
  }, [commentOrder]);

  // Scroll the cursored comment into view after an arrow move (mirrors the board
  // / timeline / meeting scroll effects).
  useEffect(() => {
    if (commentCursorId == null) return;
    document
      .querySelector(`[data-comment-cursor-id="${commentCursorId}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [commentCursorId]);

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

  const detailParent =
    detailItem?.parentId != null
      ? (items.find((x) => x.id === detailItem.parentId) ?? null)
      : null;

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
                    onAddComment={addComment}
                    onRemoveComment={removeComment}
                    commentCursorId={
                      cursorRegion === "comments" ? commentCursorId : null
                    }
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
                        onAddComment={(body) =>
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
                          })
                        }
                        onRemoveComment={(commentId) =>
                          persistWiki({
                            ...base,
                            comments: base.comments.filter(
                              (c) => c.id !== commentId,
                            ),
                          })
                        }
                        commentCursorId={
                          cursorRegion === "comments" ? commentCursorId : null
                        }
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
                    onAddComment={addMeetingComment}
                    onRemoveComment={removeMeetingComment}
                    commentCursorId={
                      cursorRegion === "comments" ? commentCursorId : null
                    }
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
