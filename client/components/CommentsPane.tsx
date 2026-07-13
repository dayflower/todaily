import { Captions, CaptionsOff } from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
} from "react";
import { useStickToBottom } from "../hooks/useStickToBottom";
import { CollapseChevron } from "./CollapseChevron";
import { CollapsiblePaneBody } from "./CollapsiblePaneBody";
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
   * header to mark the focused pane (mirrors the timeline / dailyTasks panes).
   */
  active?: boolean;
  /** Whether read-only system milestones show in the thread (view preference). */
  showSystemMessages: boolean;
  /** Flip the system-message visibility (the header toggle). */
  onToggleSystemMessages: () => void;
}

// The Slack-style Comments pane shared by the item / dailyTask / wiki views:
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
  showSystemMessages,
  onToggleSystemMessages,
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
      // Its own region name now that Comments sits in the right column: the center
      // Sub pane keeps `data-pane="sub"` (the Activity timeline), so Comments
      // reports `comments` for the keyboard hook's pane → region mapping.
      data-pane="comments"
      // Slate-tinted (slate-50 body, slate-100 header) — the cue that tells this
      // pane apart from the near-identical Timeline pane, which wears a warm amber
      // tint instead. SPEC-agnostic visual nicety.
      className="flex shrink-0 flex-col border-t border-slate-200 bg-slate-50"
    >
      {/* Draggable body ↔ comments boundary — only while expanded (a collapsed
          pane has no height to resize; the pinned composer keeps its own). Tint
          the handle's resting strip to the header's slate-100 so it reads as the
          top of the header band, not a paler seam (the handle is transparent, so
          its wrapper's color shows through at rest; it still tints on hover). */}
      {!collapsed && (
        <div className="shrink-0 bg-slate-100">
          <ResizeHandle axis="y" onPointerDown={onResizeSubPane} />
        </div>
      )}

      {/* Header: a collapse toggle (chevron + label + count badge) on the left and
          the system-message visibility toggle on the right (mirrors the Activity
          header's layout). */}
      <div
        className={`flex w-full shrink-0 items-center justify-between border-b-2 bg-slate-100 px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400 transition-colors ${
          // Collapsed, this bar is the whole pane — give its bottom edge the same
          // breathing room as the top; expanded, the scroll list sits right below.
          collapsed ? "pb-2.5" : "pb-1.5"
        } ${
          // Underline the header while this is the active keyboard region — the
          // focused-pane cue. Inactive, a 1px slate-200 separator (drawn as a
          // shadow so the reserved border-b-2 keeps the height from shifting);
          // active, the amber border overrides it.
          active
            ? "border-primary-400"
            : "border-transparent shadow-[0_1px_0_0_var(--color-slate-200)]"
        }`}
      >
        <Tooltip label={collapsed ? "Show comments" : "Hide comments"}>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            // A button doesn't inherit text-transform/letter-spacing — repeat them
            // so the label renders "COMMENTS" like the other panes' headers.
            className="flex cursor-pointer items-center gap-1.5 uppercase tracking-wide hover:text-slate-600"
          >
            <CollapseChevron collapsed={collapsed} />
            Comments
            {count > 0 && (
              <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-medium normal-case tabular-nums text-slate-500">
                {count}
              </span>
            )}
          </button>
        </Tooltip>
        {/* System-message visibility toggle — hides/shows the read-only milestone
            lines so the thread can read as pure comments. Hidden while collapsed
            (nothing below to filter), mirroring the Activity header. */}
        {!collapsed && (
          <Tooltip
            label={
              showSystemMessages
                ? "Hide system messages"
                : "Show system messages"
            }
          >
            <button
              type="button"
              onClick={onToggleSystemMessages}
              aria-pressed={!showSystemMessages}
              className="-my-1 flex cursor-pointer items-center rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
            >
              {showSystemMessages ? (
                <Captions size={14} />
              ) : (
                <CaptionsOff size={14} />
              )}
            </button>
          </Tooltip>
        )}
      </div>

      {/* Collapsible body. The expanded height is the draggable `subPaneHeight`,
          carried on the inner flex box; the slide-open/shut animation lives in
          the shared CollapsiblePaneBody envelope. */}
      <CollapsiblePaneBody collapsed={collapsed}>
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
      </CollapsiblePaneBody>
    </section>
  );
}
