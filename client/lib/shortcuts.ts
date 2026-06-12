// Keyboard shortcut registry (Layer 1 — modifier-based, fire anywhere including
// inside editors). The single source of truth for both the global key handler
// (`useKeybindings`) and the help overlay (`ShortcutHelp`), so the bindings and
// the cheat sheet never drift apart. Each action is wired to a handler in
// App.tsx by its `id` (App owns all mutation state); this module only declares
// the key combos, labels, and grouping. `Escape` (back / close) is handled
// separately in the hook (it must stay inert when there's nothing to close), so
// it carries `manual: true` here and appears in the help sheet only.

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
   * Display-only: the hook does NOT bind this combo (it is handled with bespoke
   * logic). Used for `Escape`.
   */
  manual?: boolean;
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
  ViewToggle: "view.toggle",
  BoardToggle: "board.toggle",
  FocusModeToggle: "focusMode.toggle",
  MeetingsToggle: "meetings.toggle",
  ComposerFocus: "composer.focus",
  ItemNew: "item.new",
  MeetingNew: "meeting.new",
  WikiNew: "wiki.new",
  ArchivedToggle: "archived.toggle",
  StarToggle: "star.toggle",
  SettingsOpen: "settings.open",
  EndOfDay: "eod",
  HelpToggle: "help.toggle",
  Back: "back",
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
    id: ShortcutId.MeetingsToggle,
    label: "Show / hide the Meetings pane",
    group: "Panes",
    combo: { key: "k", mod: true, shift: true },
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
    id: ShortcutId.MeetingNew,
    label: "New meeting",
    group: "Create",
    combo: { key: "m", mod: true, shift: true },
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
    label: "Toggle the Archived view",
    group: "Filters",
    combo: { key: "a", mod: true, shift: true },
  },
  {
    id: ShortcutId.StarToggle,
    label: "Toggle the starred-only filter",
    group: "Filters",
    combo: { key: "s", mod: true, shift: true },
  },
  // App
  {
    id: ShortcutId.SettingsOpen,
    label: "Open settings",
    group: "App",
    combo: { key: ",", mod: true },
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
    label: "Close / go back",
    group: "App",
    combo: { key: "Escape" },
    manual: true,
  },
];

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
