import { ChevronDown } from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
} from "react";
import { useStickToBottom } from "../hooks/useStickToBottom";
import { ResizeHandle } from "./ResizeHandle";
import { Tooltip } from "./Tooltip";

interface Props {
  /** Comment count — shown as a badge (and the only content cue when collapsed). */
  count: number;
  /** Identity of the current page; re-scrolls to the newest comment on switch. */
  resetKey: string;
  /** Height (px) of the expanded pane, set by the draggable boundary. */
  subPaneHeight: number;
  /** Begins a Sub pane drag (from `useDragResize`). */
  onResizeSubPane: (e: ReactPointerEvent) => void;
  /** The comment list (or its empty state) — the only scrolling content. */
  children: ReactNode;
  /** The pinned composer; omitted on read-only surfaces. */
  composer?: ReactNode;
  /**
   * Collapsed state — owned by App and shared with the activity log, so the
   * single "hide the Sub pane" preference toggles comments and activity alike
   * (and persists across pages/sessions via App's localStorage flag).
   */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /**
   * Whether the comments region is the active keyboard region — underlines the
   * header to mark the focused pane (mirrors the timeline / meetings panes).
   */
  active?: boolean;
}

// The Slack-style Comments pane shared by the item / meeting / wiki views:
// a fixed-height region (composer pinned at its foot) that the user can collapse
// to a single header row to hand all the vertical space to the body above. The
// collapsed/expanded choice is the same flag the activity log uses (App-owned).
export function CommentsPane({
  count,
  resetKey,
  subPaneHeight,
  onResizeSubPane,
  children,
  composer,
  collapsed,
  onToggleCollapsed,
  active = false,
}: Props) {
  const { scrollRef, pinToBottom } = useStickToBottom<HTMLDivElement>();

  // Auto-scroll to the newest comment whenever the list changes, we switch pages,
  // or the pane is (re)opened (mirrors the activity log). The hook keeps the view
  // pinned as the new comment's read-only Markdown body finishes laying out (it
  // grows a tick after mount, so a one-shot scroll would stop short of a
  // multi-line comment). Skipped while collapsed — the content stays mounted to
  // animate, but its height is clipped to 0.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on each change / re-open
  useEffect(() => {
    if (collapsed) return;
    pinToBottom();
  }, [resetKey, count, collapsed]);

  return (
    <section
      data-pane="sub"
      // Tinted body (slate-50) — the cue that tells this pane apart from the
      // near-identical Timeline pane, whose body is plain white (only the header
      // keeps the slate tint there). SPEC-agnostic visual nicety.
      className="flex shrink-0 flex-col border-t border-slate-200 bg-slate-50"
    >
      {/* Draggable body ↔ comments boundary — only while expanded (a collapsed
          pane has no height to resize; the pinned composer keeps its own). */}
      {!collapsed && <ResizeHandle axis="y" onPointerDown={onResizeSubPane} />}

      {/* Clickable header: chevron + label + count badge. Toggles the pane. */}
      <Tooltip label={collapsed ? "Show comments" : "Hide comments"}>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className={`flex w-full shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400 transition-colors hover:text-slate-600 ${
            // Collapsed, this bar is the whole pane — give its bottom edge the same
            // breathing room as the top; expanded, the scroll list sits right below.
            collapsed ? "pb-2.5" : "pb-1.5"
          } ${
            // Underline the header while this is the active keyboard region — the
            // focused-pane cue (transparent otherwise so the height never shifts).
            active ? "border-primary-400" : "border-transparent"
          }`}
        >
          {/* One chevron that rotates between down (open) and right (closed),
              so the toggle animates instead of swapping glyphs. */}
          <ChevronDown
            size={14}
            className={`shrink-0 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}
          />
          Comments
          {count > 0 && (
            <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-medium normal-case tabular-nums text-slate-500">
              {count}
            </span>
          )}
        </button>
      </Tooltip>

      {/* Collapsible body. The content stays mounted and a grid row animates
          between 0fr (closed) and 1fr (open) — clipped by the overflow-hidden
          child — so the pane slides open/shut instead of snapping. The expanded
          height is the draggable `subPaneHeight`, carried on the inner flex box. */}
      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
        }`}
      >
        <div
          // `inert` while closed: the content stays mounted (so it can animate)
          // but drops out of tab order and pointer interaction, matching the
          // old unmount behaviour.
          inert={collapsed || undefined}
          className={`min-h-0 overflow-hidden transition-opacity duration-200 ${
            collapsed ? "opacity-0" : "opacity-100"
          }`}
        >
          <div
            style={{ height: subPaneHeight }}
            className="flex min-h-0 flex-col"
          >
            <div
              ref={scrollRef}
              className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
            >
              {children}
            </div>
            {composer}
          </div>
        </div>
      </div>
    </section>
  );
}
