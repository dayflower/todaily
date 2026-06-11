import { ChevronDown, ChevronRight } from "lucide-react";
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
} from "react";
import { ResizeHandle } from "./ResizeHandle";
import { Tooltip } from "./Tooltip";

interface Props {
  /** Comment count — shown as a badge (and the only content cue when collapsed). */
  count: number;
  /** Identity of the current page; re-scrolls to the newest comment on switch. */
  resetKey: string;
  /** Height (px) of the expanded pane, set by the draggable boundary. */
  bottomHeight: number;
  /** Begins a bottom-pane drag (from `useDragResize`). */
  onResizeBottom: (e: ReactPointerEvent) => void;
  /** The comment list (or its empty state) — the only scrolling content. */
  children: ReactNode;
  /** The pinned composer; omitted on read-only surfaces. */
  composer?: ReactNode;
  /**
   * Collapsed state — owned by App and shared with the activity log, so the
   * single "hide the bottom pane" preference toggles comments and activity alike
   * (and persists across pages/sessions via App's localStorage flag).
   */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

// The Slack-style bottom comment pane shared by the item / meeting / wiki views:
// a fixed-height region (composer pinned at its foot) that the user can collapse
// to a single header row to hand all the vertical space to the body above. The
// collapsed/expanded choice is the same flag the activity log uses (App-owned).
export function CommentPane({
  count,
  resetKey,
  bottomHeight,
  onResizeBottom,
  children,
  composer,
  collapsed,
  onToggleCollapsed,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to the newest comment whenever the list changes, we switch pages,
  // or the pane is (re)opened (mirrors the activity log). No-ops while collapsed
  // since the scroll container isn't mounted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-scroll on each change / re-open
  useEffect(() => {
    if (collapsed) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [resetKey, count, collapsed]);

  return (
    <section
      style={collapsed ? undefined : { height: bottomHeight }}
      className="flex shrink-0 flex-col border-t border-slate-200 bg-slate-50"
    >
      {/* Draggable body ↔ comments boundary — only while expanded (a collapsed
          pane has no height to resize; the pinned composer keeps its own). */}
      {!collapsed && <ResizeHandle axis="y" onPointerDown={onResizeBottom} />}

      {/* Clickable header: chevron + label + count badge. Toggles the pane. */}
      <Tooltip label={collapsed ? "Show comments" : "Hide comments"}>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className={`flex w-full shrink-0 cursor-pointer items-center gap-1.5 px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-400 transition-colors hover:text-slate-600 ${
            // Collapsed, this bar is the whole pane — give its bottom edge the same
            // breathing room as the top; expanded, the scroll list sits right below.
            collapsed ? "pb-2.5" : "pb-1.5"
          }`}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          Comments
          {count > 0 && (
            <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-medium normal-case tabular-nums text-slate-500">
              {count}
            </span>
          )}
        </button>
      </Tooltip>

      {!collapsed && (
        <>
          <div
            ref={scrollRef}
            className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
          >
            {children}
          </div>
          {composer}
        </>
      )}
    </section>
  );
}
