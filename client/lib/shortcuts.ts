// Keyboard shortcut registry (Layer 1 — modifier-based, fire anywhere including
// inside editors). The single source of truth for both the global key handler
// (`useKeybindings`) and the help overlay (`ShortcutHelp`), so the bindings and
// the cheat sheet never drift apart. Each action is wired to a handler in
// App.tsx by its `id` (App owns all mutation state); this module only declares
// the key combos, labels, and grouping. `Escape` (back / close) is handled
// separately in the hook (it must stay inert when there's nothing to close), so
// it carries `manual: true` here and appears in the help sheet only.

import type { Region } from "../domain/keyboardDispatch";
import type { MainMode, View } from "../domain/types";

/** A normalized key combo. `mod` is Cmd on macOS / Ctrl elsewhere. */
export interface Combo {
  /**
   * Normalized `KeyboardEvent.key`: single characters are lower-cased
   * (`"t"`, `"["`, `","`, `"?"`, `"0"`), named keys keep their name
   * (`"Enter"`, `"Escape"`).
   */
  key: string;
  /** Requires the platform "mod" key (⌘ on macOS, Ctrl elsewhere). */
  mod?: boolean;
  /**
   * Requires the literal Control key on every platform (⌃ on macOS; on
   * non-macOS it coincides with the primary `mod`). Used for combos that must NOT
   * be Cmd on macOS — e.g. ⌃[/⌃] for horizon nav, which avoid the OS/browser
   * history shortcuts (⌘[ on macOS, Alt+arrows on Windows/Linux).
   */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /**
   * Ignore the Shift state when matching — used for `?`, whose Shift requirement
   * is layout-dependent (US keyboards yield `"?"` only with Shift held).
   */
  ignoreShift?: boolean;
}

/**
 * The keyboard-cursor region a Layer-2 binding belongs to.
 * `board-list` / `board-kanban` are the view-specific board variants; `board`
 * marks keys shared by both. `undefined` on a Layer-2 def means "global single
 * key" (fires in any region — e.g. `Tab` pane cycling, bare `?` help).
 */
export type HintRegion =
  | "board"
  | "board-list"
  | "board-kanban"
  | "timeline"
  | "daily-task"
  | "comments";

/** A grouped, labelled shortcut binding. */
export interface ShortcutDef {
  /** Stable action id — App.tsx maps this to a handler. */
  id: string;
  /** Human-readable description (English, like the rest of the UI). */
  label: string;
  /** Help-overlay section. */
  group: string;
  combo: Combo;
  /**
   * Alternate combos that trigger the same action (e.g. `Enter` / `e` rename,
   * `#` / `Delete`). Display-only: the help sheet and hint bar render each one;
   * `combo` stays the canonical/primary. When unset the single `combo` is shown.
   */
  combos?: Combo[];
  /**
   * Display-only: the hook does NOT bind this combo (it is handled with bespoke
   * logic). Used for `Escape` and every Layer-2 single-key binding (those are
   * dispatched by App's cursor handler, not the registry loop).
   */
  manual?: boolean;
  /**
   * Which layer this binding belongs to: `1` = modifier-based
   * global commands (the default), `2` = cursor single-key commands. Drives the
   * help-sheet split into "Global (⌘)" and "Task item / cursor (single key)".
   */
  layer?: 1 | 2;
  /**
   * Layer-2 only: the cursor region this key acts in (used to filter the context
   * hint bar). `undefined` = a global single key shown in every region.
   */
  region?: HintRegion;
  /**
   * Layer-2 only: show this binding in the always-on context hint bar (SPEC#layout).
   * The help sheet lists every binding; the hint bar shows just this curated
   * subset for the focused region, so it stays a single readable line.
   */
  hint?: boolean;
}

// Action ids — referenced by both the registry and App.tsx's dispatcher.
export const ShortcutId = {
  ModeTodo: "mode.todo",
  ModeNotes: "mode.notes",
  ModeWiki: "mode.wiki",
  ModeTags: "mode.tags",
  HorizonAll: "horizon.all",
  HorizonPrev: "horizon.prev",
  HorizonNext: "horizon.next",
  HistoryBack: "history.back",
  HistoryForward: "history.forward",
  // Palette-only horizon jumps (no key binding): show a specific horizon's board
  // directly. Dispatched by `runShortcut` but absent from `SHORTCUTS`, so they
  // never appear in the help sheet / hint bar — only in the ⌘K palette.
  HorizonToday: "horizon.today",
  HorizonWeek: "horizon.week",
  HorizonSomeday: "horizon.someday",
  ViewToggle: "view.toggle",
  BoardToggle: "board.toggle",
  FocusModeToggle: "focusMode.toggle",
  DailyTasksToggle: "dailyTasks.toggle",
  ComposerFocus: "composer.focus",
  ItemNew: "item.new",
  DailyTaskNew: "dailyTask.new",
  WikiNew: "wiki.new",
  ArchivedToggle: "archived.toggle",
  StarToggle: "star.toggle",
  HideDoneToggle: "hidedone.toggle",
  SettingsOpen: "settings.open",
  CommandPalette: "command.palette",
  EndOfDay: "eod",
  HelpToggle: "help.toggle",
  Back: "back",
  // Layer 2 — cursor single-key commands. All `manual` /
  // display-only: App's cursor dispatcher (`handleItemKey`) owns the real
  // bindings; these entries exist so the help sheet + hint bar never drift.
  CursorMove: "cursor.move",
  CursorExpand: "cursor.expand",
  CursorOpen: "cursor.open",
  CursorDone: "cursor.done",
  CursorStatus: "cursor.status",
  CursorHorizon: "cursor.horizon",
  CursorStar: "cursor.star",
  CursorRename: "cursor.rename",
  CursorDelete: "cursor.delete",
  KanbanMove: "kanban.move",
  KanbanMoveCard: "kanban.moveCard",
  KanbanReorder: "kanban.reorder",
  TimelineMove: "timeline.move",
  TimelineEdit: "timeline.edit",
  TimelineReply: "timeline.reply",
  TimelineDelete: "timeline.delete",
  DailyTaskMove: "dailyTask.move",
  DailyTaskOpen: "dailyTask.open",
  DailyTaskDone: "daily-task.done",
  DailyTaskStar: "dailyTask.star",
  DailyTaskDelete: "dailyTask.delete",
  CommentMove: "comment.move",
  CommentReply: "comment.reply",
  CommentDelete: "comment.delete",
  PaneCycle: "pane.cycle",
  HelpKey: "help.key",
} as const;

export const SHORTCUTS: ShortcutDef[] = [
  // Navigation
  {
    id: ShortcutId.ModeTodo,
    label: "Todo board",
    group: "Navigation",
    combo: { key: "1", mod: true },
  },
  {
    id: ShortcutId.ModeNotes,
    label: "Daily notes",
    group: "Navigation",
    combo: { key: "2", mod: true },
  },
  {
    id: ShortcutId.ModeWiki,
    label: "Wiki index",
    group: "Navigation",
    combo: { key: "3", mod: true },
  },
  {
    id: ShortcutId.ModeTags,
    label: "Tags index",
    group: "Navigation",
    combo: { key: "4", mod: true },
  },
  {
    id: ShortcutId.HorizonAll,
    label: "All-horizons board",
    group: "Navigation",
    combo: { key: "0", mod: true },
  },
  {
    id: ShortcutId.HorizonPrev,
    label: "Previous view (Today ↔ Week ↔ Someday ↔ All)",
    group: "Navigation",
    combo: { key: "[", ctrl: true },
  },
  {
    id: ShortcutId.HorizonNext,
    label: "Next view (Today ↔ Week ↔ Someday ↔ All)",
    group: "Navigation",
    combo: { key: "]", ctrl: true },
  },
  {
    id: ShortcutId.ViewToggle,
    label: "Toggle List / Kanban",
    group: "Navigation",
    combo: { key: "v", mod: true, shift: true },
  },
  // Browser-style history back / forward — ⌘[ / ⌘] (Ctrl elsewhere). The ⌃[/⌃]
  // pair above is deliberately used for horizon nav so these stay free for the
  // OS/browser history idiom (see the Combo.ctrl doc).
  {
    id: ShortcutId.HistoryBack,
    label: "Back (navigation history)",
    group: "Navigation",
    combo: { key: "[", mod: true },
  },
  {
    id: ShortcutId.HistoryForward,
    label: "Forward (navigation history)",
    group: "Navigation",
    combo: { key: "]", mod: true },
  },
  // Panes
  {
    id: ShortcutId.BoardToggle,
    label: "Show / hide the Todo board",
    group: "Panes",
    combo: { key: "t", mod: true, shift: true },
  },
  {
    id: ShortcutId.FocusModeToggle,
    label: "Focus mode (hide comments / activity)",
    group: "Panes",
    combo: { key: ".", mod: true },
  },
  {
    id: ShortcutId.DailyTasksToggle,
    label: "Show / hide the Daily tasks pane",
    group: "Panes",
    combo: { key: "g", mod: true, shift: true },
  },
  {
    id: ShortcutId.ComposerFocus,
    label: "Focus the composer (note / comment)",
    group: "Panes",
    combo: { key: "Enter", mod: true },
  },
  // Create
  {
    id: ShortcutId.ItemNew,
    label: "New item",
    group: "Create",
    combo: { key: "n", mod: true },
  },
  {
    id: ShortcutId.DailyTaskNew,
    label: "New daily task",
    group: "Create",
    combo: { key: "t", mod: true },
  },
  {
    id: ShortcutId.WikiNew,
    label: "New scratch wiki page",
    group: "Create",
    combo: { key: "n", mod: true, shift: true },
  },
  // Filters
  {
    id: ShortcutId.ArchivedToggle,
    label: "Show the Archived view",
    group: "Filters",
    combo: { key: "a", mod: true, shift: true },
  },
  {
    id: ShortcutId.StarToggle,
    label: "Toggle the starred-only filter",
    group: "Filters",
    combo: { key: "s", mod: true, shift: true },
  },
  {
    id: ShortcutId.HideDoneToggle,
    label: "Toggle the hide-done filter",
    group: "Filters",
    combo: { key: "d", mod: true, shift: true },
  },
  // App
  {
    id: ShortcutId.SettingsOpen,
    label: "Open settings",
    group: "App",
    combo: { key: ",", mod: true },
  },
  {
    id: ShortcutId.CommandPalette,
    label: "Run a command",
    group: "App",
    combo: { key: "k", mod: true },
  },
  {
    id: ShortcutId.EndOfDay,
    label: "End of day (export, clear, archive)",
    group: "App",
    combo: { key: "e", mod: true, shift: true },
  },
  {
    id: ShortcutId.HelpToggle,
    label: "Show keyboard shortcuts",
    group: "App",
    combo: { key: "?", mod: true, ignoreShift: true },
  },
  {
    id: ShortcutId.Back,
    label: "Close / go back / blur cursor",
    group: "App",
    combo: { key: "Escape" },
    manual: true,
  },

  // --- Layer 2: cursor single-key commands (display-only) -------------------
  // Board (List + Kanban share these; the row-only ones carry `board-list`, the
  // grid-only ones `board-kanban`). All `manual` so the registry loop skips them.
  {
    id: ShortcutId.CursorMove,
    label: "Move cursor",
    group: "Board cursor",
    combo: { key: "ArrowDown" },
    combos: [{ key: "ArrowUp" }, { key: "ArrowDown" }],
    manual: true,
    layer: 2,
    region: "board-list",
  },
  {
    id: ShortcutId.CursorExpand,
    label: "Expand / collapse subtree",
    group: "Board cursor",
    combo: { key: "ArrowRight" },
    combos: [{ key: "ArrowRight" }, { key: "ArrowLeft" }],
    manual: true,
    layer: 2,
    region: "board-list",
  },
  {
    id: ShortcutId.CursorDone,
    label: "Toggle done",
    group: "Board cursor",
    combo: { key: "x" },
    manual: true,
    layer: 2,
    region: "board",
    hint: true,
  },
  {
    id: ShortcutId.CursorStatus,
    label: "Open status menu",
    group: "Board cursor",
    combo: { key: "s" },
    manual: true,
    layer: 2,
    region: "board-list",
    hint: true,
  },
  {
    id: ShortcutId.CursorHorizon,
    label: "Open horizon menu",
    group: "Board cursor",
    combo: { key: "v" },
    manual: true,
    layer: 2,
    region: "board-list",
    hint: true,
  },
  {
    id: ShortcutId.CursorStar,
    label: "Toggle star",
    group: "Board cursor",
    combo: { key: "*" },
    manual: true,
    layer: 2,
    region: "board",
  },
  {
    id: ShortcutId.CursorRename,
    label: "Rename in place",
    group: "Board cursor",
    combo: { key: "Enter" },
    combos: [{ key: "Enter" }, { key: "e" }],
    manual: true,
    layer: 2,
    region: "board-list",
    hint: true,
  },
  {
    id: ShortcutId.CursorOpen,
    label: "Open detail page",
    group: "Board cursor",
    combo: { key: "o" },
    combos: [{ key: "o" }, { key: "Enter", shift: true }],
    manual: true,
    layer: 2,
    region: "board",
    hint: true,
  },
  {
    id: ShortcutId.CursorDelete,
    label: "Delete (confirmed)",
    group: "Board cursor",
    combo: { key: "#" },
    combos: [{ key: "#" }, { key: "Delete" }],
    manual: true,
    layer: 2,
    region: "board",
  },
  {
    id: ShortcutId.KanbanMove,
    label: "Move cursor (grid)",
    group: "Board cursor",
    combo: { key: "ArrowDown" },
    combos: [
      { key: "ArrowUp" },
      { key: "ArrowDown" },
      { key: "ArrowLeft" },
      { key: "ArrowRight" },
    ],
    manual: true,
    layer: 2,
    region: "board-kanban",
  },
  {
    id: ShortcutId.KanbanMoveCard,
    label: "Move card to prev / next column",
    group: "Board cursor",
    combo: { key: "ArrowLeft", shift: true },
    combos: [
      { key: "ArrowLeft", shift: true },
      { key: "ArrowRight", shift: true },
    ],
    manual: true,
    layer: 2,
    region: "board-kanban",
    hint: true,
  },
  {
    id: ShortcutId.KanbanReorder,
    label: "Reorder card in column",
    group: "Board cursor",
    combo: { key: "ArrowUp", shift: true },
    combos: [
      { key: "ArrowUp", shift: true },
      { key: "ArrowDown", shift: true },
    ],
    manual: true,
    layer: 2,
    region: "board-kanban",
  },
  // Timeline (activity log) cursor.
  {
    id: ShortcutId.TimelineMove,
    label: "Move cursor",
    group: "Timeline cursor",
    combo: { key: "ArrowDown" },
    combos: [{ key: "ArrowUp" }, { key: "ArrowDown" }],
    manual: true,
    layer: 2,
    region: "timeline",
  },
  {
    id: ShortcutId.TimelineEdit,
    label: "Edit note (user entries)",
    group: "Timeline cursor",
    combo: { key: "e" },
    manual: true,
    layer: 2,
    region: "timeline",
    hint: true,
  },
  {
    id: ShortcutId.TimelineReply,
    label: "Reply to note (user entries)",
    group: "Timeline cursor",
    combo: { key: "r" },
    manual: true,
    layer: 2,
    region: "timeline",
    hint: true,
  },
  {
    id: ShortcutId.TimelineDelete,
    label: "Delete note (user entries)",
    group: "Timeline cursor",
    combo: { key: "#" },
    combos: [{ key: "#" }, { key: "Delete" }],
    manual: true,
    layer: 2,
    region: "timeline",
    hint: true,
  },
  // DailyTasks cursor.
  {
    id: ShortcutId.DailyTaskMove,
    label: "Move cursor",
    group: "DailyTasks cursor",
    combo: { key: "ArrowDown" },
    combos: [{ key: "ArrowUp" }, { key: "ArrowDown" }],
    manual: true,
    layer: 2,
    region: "daily-task",
  },
  {
    id: ShortcutId.DailyTaskOpen,
    label: "Open dailyTask",
    group: "DailyTasks cursor",
    combo: { key: "o" },
    combos: [{ key: "o" }, { key: "Enter" }],
    manual: true,
    layer: 2,
    region: "daily-task",
    hint: true,
  },
  {
    id: ShortcutId.DailyTaskDone,
    label: "Toggle done",
    group: "DailyTasks cursor",
    combo: { key: "x" },
    manual: true,
    layer: 2,
    region: "daily-task",
    hint: true,
  },
  {
    id: ShortcutId.DailyTaskStar,
    label: "Toggle star",
    group: "DailyTasks cursor",
    combo: { key: "*" },
    manual: true,
    layer: 2,
    region: "daily-task",
  },
  {
    id: ShortcutId.DailyTaskDelete,
    label: "Delete (confirmed)",
    group: "DailyTasks cursor",
    combo: { key: "#" },
    combos: [{ key: "#" }, { key: "Delete" }],
    manual: true,
    layer: 2,
    region: "daily-task",
  },
  // Comments cursor (item detail / dailyTask / wiki Comments pane).
  {
    id: ShortcutId.CommentMove,
    label: "Move cursor",
    group: "Comments cursor",
    combo: { key: "ArrowDown" },
    combos: [{ key: "ArrowUp" }, { key: "ArrowDown" }],
    manual: true,
    layer: 2,
    region: "comments",
  },
  {
    id: ShortcutId.CommentReply,
    label: "Reply to comment",
    group: "Comments cursor",
    combo: { key: "r" },
    manual: true,
    layer: 2,
    region: "comments",
    hint: true,
  },
  {
    id: ShortcutId.CommentDelete,
    label: "Delete comment (confirmed)",
    group: "Comments cursor",
    combo: { key: "#" },
    combos: [{ key: "#" }, { key: "Delete" }],
    manual: true,
    layer: 2,
    region: "comments",
    hint: true,
  },
  // Global single keys (every region).
  {
    id: ShortcutId.PaneCycle,
    label: "Cycle panes",
    group: "Cursor",
    combo: { key: "Tab" },
    combos: [{ key: "Tab" }, { key: "Tab", shift: true }],
    manual: true,
    layer: 2,
    hint: true,
  },
  {
    id: ShortcutId.HelpKey,
    label: "Show keyboard shortcuts",
    group: "Cursor",
    combo: { key: "?", ignoreShift: true },
    manual: true,
    layer: 2,
    hint: true,
  },
];

/** The combos to display for a binding (its alternates, or its single combo). */
export function shortcutCombos(def: ShortcutDef): Combo[] {
  return def.combos ?? [def.combo];
}

// Does a Layer-2 binding's region apply when the cursor is in `active`? A
// `board` binding shows on both board views; the view-specific ones only on
// their own; `undefined` (global single keys) shows everywhere.
function regionApplies(
  defRegion: HintRegion | undefined,
  active: HintRegion,
): boolean {
  if (defRegion === undefined) return true;
  if (defRegion === "board") {
    return active === "board-list" || active === "board-kanban";
  }
  return defRegion === active;
}

/**
 * The curated set of Layer-2 bindings shown in the context hint bar for the
 * focused region — the `hint`-flagged entries whose region
 * applies, plus the global single keys. `region` is `null` when no cursor pane
 * is focused (a full-page route / the composer), leaving just the globals.
 */
export function hintBarShortcuts(region: HintRegion | null): ShortcutDef[] {
  return SHORTCUTS.filter(
    (def) =>
      def.layer === 2 &&
      def.hint &&
      (region === null
        ? def.region === undefined
        : regionApplies(def.region, region)),
  );
}

/** True on macOS (drives ⌘-vs-Ctrl matching and display). */
export function isMacPlatform(): boolean {
  // Prefer the preload bridge's flag (set before renderer scripts run); fall
  // back to the UA so this still resolves outside Electron (the static demo).
  if (typeof window !== "undefined" && window.todailyPlatform) {
    return window.todailyPlatform === "darwin";
  }
  if (typeof navigator === "undefined") return false;
  const p = navigator.platform || navigator.userAgent || "";
  return /Mac|iPhone|iPad|iPod/i.test(p);
}

// Normalize a `KeyboardEvent.key` to the registry's convention: single
// characters lower-cased, named keys kept verbatim.
function normalizeKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/**
 * Does this keyboard event match `combo`? Pure (testable) — pass the platform
 * so tests don't depend on the host. The "mod" key is ⌘ on macOS / Ctrl
 * elsewhere; the opposite modifier must NOT be held (so Ctrl+T on macOS doesn't
 * trip a ⌘T binding).
 *
 * `layoutChar` is the character the current keyboard layout maps `e.code` to
 * (from `navigator.keyboard.getLayoutMap()`), supplied by the hook. It's matched
 * in addition to `e.key` so punctuation combos like ⌘[ work under a non-US
 * layout or an active IME, where `e.key` is unreliable (a JIS keyboard or an IME
 * may report `e.key` as `"Process"`/a Japanese char rather than `"["`).
 */
export function matchesCombo(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">,
  combo: Combo,
  isMac: boolean,
  layoutChar?: string,
): boolean {
  // Resolve the exact modifier states this combo requires. `mod` is the platform
  // primary (⌘ on macOS / Ctrl elsewhere); `ctrl` is the literal Control key on
  // every platform (on non-macOS it coincides with `mod`). Every modifier not
  // required must be up — so ⌃[ never trips on ⌘[, and vice versa.
  const needMeta = isMac ? !!combo.mod : false;
  const needCtrl = (!isMac && !!combo.mod) || !!combo.ctrl;
  if (e.metaKey !== needMeta) return false;
  if (e.ctrlKey !== needCtrl) return false;
  if (e.altKey !== !!combo.alt) return false;
  if (!combo.ignoreShift && e.shiftKey !== !!combo.shift) return false;
  if (normalizeKey(e.key) === combo.key) return true;
  if (layoutChar !== undefined && normalizeKey(layoutChar) === combo.key) {
    return true;
  }
  return false;
}

// How a key reads in the cheat sheet / tooltips.
const ARROW_LABEL: Record<string, string> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};

function keyLabel(key: string, isMac: boolean): string {
  if (key === "Enter") return isMac ? "↩" : "Enter";
  if (key === "Escape") return "Esc";
  if (ARROW_LABEL[key]) return ARROW_LABEL[key];
  if (key.length === 1) return key.toUpperCase();
  return key;
}

/** Render a combo for display (e.g. `⌘⇧T` on macOS, `Ctrl+Shift+T` elsewhere). */
export function formatCombo(combo: Combo, isMac: boolean): string {
  const k = keyLabel(combo.key, isMac);
  if (isMac) {
    return (
      (combo.ctrl ? "⌃" : "") +
      (combo.mod ? "⌘" : "") +
      (combo.alt ? "⌥" : "") +
      (combo.shift ? "⇧" : "") +
      k
    );
  }
  const parts: string[] = [];
  // `mod` and the literal `ctrl` are both the Control key off macOS — one label.
  if (combo.mod || combo.ctrl) parts.push("Ctrl");
  if (combo.alt) parts.push("Alt");
  if (combo.shift) parts.push("Shift");
  parts.push(k);
  return parts.join("+");
}

/** Look up a binding's display string by action id (for tooltips). */
export function shortcutLabel(id: string, isMac: boolean): string | null {
  const def = SHORTCUTS.find((s) => s.id === id);
  return def ? formatCombo(def.combo, isMac) : null;
}

/**
 * A built-in app action exposed in the ⌘K command palette. `id` is the action
 * id `runShortcut` dispatches on; `keyLabel` is the bound shortcut's display
 * string (e.g. `⌘1`), or `null` for a palette-only command with no key binding.
 */
export interface InternalCommand {
  id: string;
  label: string;
  keyLabel: string | null;
}

/**
 * The internal commands listed in the ⌘K palette: every Layer-1 shortcut action
 * (minus the palette toggle itself and Back/Escape) plus the palette-only
 * horizon jumps. The labels and key hints come straight from `SHORTCUTS`, so the
 * palette never drifts from the registry. Sorting is the palette's job.
 */
export function internalCommands(isMac: boolean): InternalCommand[] {
  const fromRegistry = SHORTCUTS.filter(
    (s) =>
      (s.layer ?? 1) === 1 &&
      s.id !== ShortcutId.CommandPalette &&
      s.id !== ShortcutId.Back,
  ).map((s) => ({
    id: s.id,
    label: s.label,
    keyLabel: formatCombo(s.combo, isMac),
  }));
  const horizonJumps: InternalCommand[] = [
    { id: ShortcutId.HorizonToday, label: "Today board", keyLabel: null },
    { id: ShortcutId.HorizonWeek, label: "Week board", keyLabel: null },
    { id: ShortcutId.HorizonSomeday, label: "Someday board", keyLabel: null },
  ];
  return [...fromRegistry, ...horizonJumps];
}

/**
 * The macOS titlebar's section label for the active route (mirrors the main
 * column's route precedence in App). Pure — extracted from App so it's unit
 * testable and the precedence order reads as one list.
 */
export function titleBarLabelFor(route: {
  settingsOpen: boolean;
  /** True when the `#/item/:id` route is up AND its item has resolved. */
  detailItem: boolean;
  wikiName: string | null;
  dailyTaskId: string | null;
  tagName: string | null;
  mode: MainMode;
}): string {
  const { settingsOpen, detailItem, wikiName, dailyTaskId, tagName, mode } =
    route;
  if (settingsOpen) return "Settings";
  if (detailItem) return "Todo";
  if (wikiName) return "Wiki";
  if (dailyTaskId) return "Daily task notes";
  if (tagName) return "Tag";
  if (mode === "todo") return "Todo";
  if (mode === "notes") return "Daily notes";
  if (mode === "tags") return "Tags";
  return "Wiki";
}

/**
 * The context hint bar's region (SPEC#layout): which pane's key hints to show,
 * tracking the focused, on-screen cursor region — `null` (globals only) when no
 * cursor pane is up: Settings, a full-page route (board/timeline gone, but the
 * Daily tasks pane persists), the all-horizons board (not cursor-navigable), or
 * a collapsed pane. Pure — extracted from App for unit testability.
 */
export function hintRegionFor(args: {
  /** The keyboard hook's focused cursor region. */
  region: Region;
  settingsOpen: boolean;
  detailId: string | null;
  dailyTaskId: string | null;
  wikiName: string | null;
  tagName: string | null;
  view: View;
  archived: boolean;
  boardCollapsed: boolean;
  subPaneCollapsed: boolean;
  dailyTasksVisible: boolean;
}): HintRegion | null {
  const {
    region,
    settingsOpen,
    detailId,
    dailyTaskId,
    wikiName,
    tagName,
    view,
    archived,
    boardCollapsed,
    subPaneCollapsed,
    dailyTasksVisible,
  } = args;
  if (settingsOpen) return null;
  if (region === "daily-task" && dailyTasksVisible) return "daily-task";
  // A comment surface is up (item / dailyTask / wiki page) and the pane shows.
  const commentSurface = !!(detailId || dailyTaskId || wikiName);
  if (region === "comments" && commentSurface && !subPaneCollapsed)
    return "comments";
  // Any other overlay route: globals only (the board / timeline are gone).
  if (commentSurface || tagName) return null;
  if (region === "board" && !boardCollapsed && !archived) {
    // The all-horizons board is not cursor-navigable — no hints for it.
    return view === "kanban"
      ? "board-kanban"
      : view === "list"
        ? "board-list"
        : null;
  }
  if (region === "timeline" && !subPaneCollapsed) return "timeline";
  return null;
}
