import {
  Focus,
  Library,
  ListChecks,
  NotebookPen,
  Plus,
  Settings,
  Sunset,
  Tags,
} from "lucide-react";
import appIcon from "../assets/app-icon.png";
import type { MainMode } from "../domain/types";
import { isMacPlatform, ShortcutId, shortcutLabel } from "../lib/shortcuts";
import { Tooltip } from "./Tooltip";

// Append a binding's display string to a tooltip label (e.g. "Todo board · ⌘1").
function withKey(label: string, id: string, isMac: boolean): string {
  const key = shortcutLabel(id, isMac);
  return key ? `${label} · ${key}` : label;
}

// Top-to-bottom order of the view toggles. Drives the sliding selection
// background: its vertical offset is the active mode's index times one step
// (a size-9 button + gap-1, i.e. 2.25rem + 0.25rem = 2.5rem).
const MODE_ORDER: MainMode[] = ["todo", "notes", "wiki", "tags"];

interface Props {
  /**
   * End-of-day (SPEC#timeline / SPEC#layout): export the day's activity log, clear it, and
   * archive all done items (moved here from the old toolbar).
   */
  onEndOfDay: () => void;
  /** Open the settings page. */
  onSettings: () => void;
  /**
   * The mode whose main view is currently on screen (including the Wiki
   * index): `todo` floats the TODO board over the log, `notes` the
   * daily-notes document, `wiki` the standalone Wiki index (SPEC#wiki). `null`
   * when an overlaying page (item / wiki / dailyTask detail) or Settings is up —
   * none of the three toggles are highlighted (the "no mode" shadow state).
   */
  mode: MainMode | null;
  onMode: (mode: MainMode) => void;
  /**
   * Whether today's daily-notes document has any content — drives a small dot on
   * the Daily notes icon so the day's notes are discoverable at a glance even
   * when another view is on screen.
   */
  notesIndicator: boolean;
  /**
   * Create a fresh scratch wiki page (the date+time-named quick-capture page),
   * revealed by hovering the Wiki toggle. Navigates straight into the new page.
   */
  onNewWiki: () => void;
  /**
   * Focus mode — the shared "Sub pane collapsed" flag. When on, the comment /
   * Timeline pane is hidden everywhere to maximize the main content; the toggle
   * stays in sync with the in-pane chevron headers.
   */
  focusMode: boolean;
  onToggleFocus: () => void;
}

// The thin left icon rail (SPEC#timeline): always present — including loading and
// detail routes. App mark on top (static brand, not a control); a Todo/Notes/Wiki
// view toggle in the middle; settings + End of day on the bottom. Icons are
// placeholders; no text labels — icon + tooltip only.
export function Rail({
  onEndOfDay,
  onSettings,
  mode,
  onMode,
  notesIndicator,
  onNewWiki,
  focusMode,
  onToggleFocus,
}: Props) {
  const isMac = isMacPlatform();
  // Index of the highlighted toggle, or -1 when no mode is active (detail /
  // settings routes) — the sliding background is hidden in that case.
  const activeIndex = mode ? MODE_ORDER.indexOf(mode) : -1;
  return (
    <nav className="relative z-30 flex w-14 shrink-0 flex-col items-center justify-between border-r border-slate-200 bg-slate-100 py-3">
      {/* Top cluster: the brand mark with the mode toggle pinned directly below
          it, so the Todo/Notes switch sits near the top of the rail rather than
          floating in the middle. */}
      <div className="flex flex-col items-center gap-4">
        {/* App mark: the real app icon (the full-bleed Liquid Glass art) is the
            resting brand mark at the top of the rail — shown alone, with no
            backing. On hover a dark pill grows rightward from behind the icon's
            centre to reveal the "todaily" name; only its right end is rounded, the
            left edge tucks under the icon. At rest the pill is zero-width, so none
            of the dark backing shows and the icon's own squircle stays clean. */}
        <div className="group relative size-9">
          {/* The pill starts at the icon's horizontal centre (left-1/2) and is
              clipped to zero width at rest, expanding on hover. Right-only rounding
              gives the emerging-from-the-icon look. */}
          <div className="absolute top-0 left-1/2 z-40 flex h-9 w-0 items-center overflow-hidden rounded-r-lg bg-primary-100 text-primary-700 transition-all duration-300 ease-out group-hover:w-24 group-hover:shadow-lg">
            <span className="select-none whitespace-nowrap pr-3 pl-8 font-semibold text-sm">
              todaily
            </span>
          </div>
          <img
            src={appIcon}
            alt=""
            aria-hidden="true"
            className="absolute top-0 left-0 z-50 size-9"
            draggable={false}
          />
        </div>
        {/* View toggle (including the Wiki index): pick the main
            column view — the TODO board, the daily-notes document, or the
            standalone Wiki index (SPEC#wiki). The selected one gets a soft primary
            tint (distinct from the saturated brand badge above). Todo/Notes keep
            the log + composer; Wiki is a standalone index. */}
        <div className="relative flex flex-col items-center gap-1">
          {/* Shared selection background: a single primary-tinted pill that
              *slides* between the toggles (a `transform`, mirroring
              SlidingPillSelector) rather than each button swapping its own
              backing. Sits behind the icons (z-0) so their glyphs stay on top;
              hidden when no mode is active. Wiki keeps its own hover-expand panel
              backing on top of this. */}
          {activeIndex >= 0 && (
            <span
              aria-hidden
              className="rail-selection-pill pointer-events-none absolute top-0 left-1/2 z-0 size-9 rounded-lg bg-primary-100 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                transform: `translate(-50%, calc(${activeIndex} * 2.5rem))`,
              }}
            />
          )}
          <Tooltip label={withKey("Todo board", ShortcutId.ModeTodo, isMac)}>
            <button
              type="button"
              onClick={() => onMode("todo")}
              aria-pressed={mode === "todo"}
              className={[
                "relative z-10 grid size-9 cursor-pointer place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                mode === "todo"
                  ? "text-primary-700"
                  : "text-slate-500 hover:bg-slate-200",
              ].join(" ")}
            >
              <ListChecks size={20} />
            </button>
          </Tooltip>
          <Tooltip label={withKey("Daily notes", ShortcutId.ModeNotes, isMac)}>
            <button
              type="button"
              onClick={() => onMode("notes")}
              aria-pressed={mode === "notes"}
              className={[
                "relative z-10 grid size-9 cursor-pointer place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                mode === "notes"
                  ? "text-primary-700"
                  : "text-slate-500 hover:bg-slate-200",
              ].join(" ")}
            >
              <NotebookPen size={20} />
              {/* A small dot when the day's notes hold any content — a glanceable
                  hint that there's something written, even from another view. */}
              {notesIndicator ? (
                <span
                  aria-hidden
                  className="absolute right-1 bottom-1 size-1.5 rounded-full bg-primary-500"
                />
              ) : null}
            </button>
          </Tooltip>
          {/* Wiki toggle with a hover-reveal quick-create (mirrors the brand
              badge's slide-out): the slot holds a size-9 box, but the inner panel
              is absolutely positioned and grows rightward on hover to expose a
              "+" that mints a fresh scratch page. Nested buttons aren't allowed,
              so the toggle and the "+" are siblings inside the expanding panel
              rather than one button containing another. */}
          <div className="group/wiki relative size-9">
            <div
              className={[
                // z-10 keeps the panel above the sliding selection pill (z-0).
                // When selected, the pill provides the resting backing, so the
                // panel only paints its own background once hover-expanded (to
                // cover the revealed "+"); otherwise the two would double up.
                "absolute top-0 left-0 z-10 flex h-9 w-9 items-center overflow-hidden rounded-lg transition-all duration-300 ease-out group-hover/wiki:w-18",
                mode === "wiki"
                  ? "text-primary-700 group-hover/wiki:bg-primary-100 group-hover/wiki:shadow-lg"
                  : "text-slate-500 group-hover/wiki:bg-slate-200 group-hover/wiki:shadow-lg",
              ].join(" ")}
            >
              <Tooltip label={withKey("Wiki", ShortcutId.ModeWiki, isMac)}>
                <button
                  type="button"
                  onClick={() => onMode("wiki")}
                  aria-pressed={mode === "wiki"}
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg transition-transform duration-150 active:scale-95"
                >
                  <Library size={20} />
                </button>
              </Tooltip>
              <Tooltip
                label={withKey(
                  "New scratch wiki page",
                  ShortcutId.WikiNew,
                  isMac,
                )}
              >
                <button
                  type="button"
                  onClick={onNewWiki}
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors duration-150 hover:text-primary-700 active:scale-90"
                >
                  <Plus size={18} />
                </button>
              </Tooltip>
            </div>
          </div>
          {/* Tags index (SPEC#tags): the cross-cutting tag list — a peer view of
              Todo / Notes / Wiki. Opening a tag routes to its `#/tag/:name`
              search page. Like Wiki, it hosts no composer. */}
          <Tooltip label={withKey("Tags", ShortcutId.ModeTags, isMac)}>
            <button
              type="button"
              onClick={() => onMode("tags")}
              aria-pressed={mode === "tags"}
              className={[
                "relative z-10 grid size-9 cursor-pointer place-items-center rounded-lg transition-colors duration-150 active:scale-95",
                mode === "tags"
                  ? "text-primary-700"
                  : "text-slate-500 hover:bg-slate-200",
              ].join(" ")}
            >
              <Tags size={20} />
            </button>
          </Tooltip>
        </div>
      </div>
      <div className="flex flex-col items-center gap-1">
        {/* Focus toggle: collapse the comment / Timeline pane everywhere to
            maximize the main content (the shared `subPaneCollapsed` flag). Tinted
            "pressed" while focus mode is on, like the view toggles above. */}
        <Tooltip
          label={withKey(
            focusMode
              ? "Show comments / activity"
              : "Focus mode — hide comments / activity",
            ShortcutId.FocusModeToggle,
            isMac,
          )}
        >
          <button
            type="button"
            onClick={onToggleFocus}
            aria-pressed={focusMode}
            className={[
              "grid size-9 cursor-pointer place-items-center rounded-lg",
              focusMode
                ? "bg-primary-100 text-primary-700"
                : "text-slate-500 hover:bg-slate-200",
            ].join(" ")}
          >
            <Focus size={20} />
          </button>
        </Tooltip>
        <Tooltip label={withKey("Settings", ShortcutId.SettingsOpen, isMac)}>
          <button
            type="button"
            onClick={onSettings}
            className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-slate-200 active:scale-95"
          >
            <Settings size={20} />
          </button>
        </Tooltip>
        {/* Undo end-of-day lives in the post-EOD greeting card (DayGreeting),
            not here — the rail keeps just Settings + End of day. */}
        <Tooltip
          label={withKey(
            "Export the day's log, then clear it and archive done items",
            ShortcutId.EndOfDay,
            isMac,
          )}
        >
          <button
            type="button"
            onClick={onEndOfDay}
            className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors duration-150 hover:bg-slate-200 active:scale-95"
          >
            <Sunset size={20} />
          </button>
        </Tooltip>
      </div>
    </nav>
  );
}
