import type { PointerEvent as ReactPointerEvent } from "react";

interface Props {
  /** "x" for a vertical divider (resizes width), "y" for a horizontal one. */
  axis: "x" | "y";
  /** Begins the drag (from `useDragResize`). Omit for a double-click-only handle. */
  onPointerDown?: (e: ReactPointerEvent) => void;
  /** Double-click action, e.g. collapse/expand the adjacent pane. */
  onDoubleClick?: () => void;
  className?: string;
}

// A thin, transparent splitter between two panes. Invisible at rest, it tints on
// hover and shows the matching resize cursor; the actual drag lives in
// `useDragResize`, which tracks the pointer on `window`. With no `onPointerDown`
// (e.g. when the adjacent pane is collapsed) it becomes a pure double-click
// affordance and shows a plain pointer cursor instead.
export function ResizeHandle({
  axis,
  onPointerDown,
  onDoubleClick,
  className = "",
}: Props) {
  const resizeCursor =
    onPointerDown == null
      ? "cursor-pointer"
      : axis === "x"
        ? "cursor-col-resize"
        : "cursor-row-resize";
  return (
    // A pointer-only drag affordance (no keyboard semantics — the panes have
    // sensible defaults and the move it offers is purely cosmetic), so it stays
    // out of the a11y tree rather than claiming an interactive role it can't honor.
    <div
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className={[
        "shrink-0 bg-transparent transition-colors hover:bg-primary-300",
        axis === "x" ? "w-1" : "h-1",
        resizeCursor,
        className,
      ].join(" ")}
    />
  );
}
