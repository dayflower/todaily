import type { PointerEvent as ReactPointerEvent } from "react";

interface Props {
  /** "x" for a vertical divider (resizes width), "y" for a horizontal one. */
  axis: "x" | "y";
  /** Begins the drag (from `useDragResize`). */
  onPointerDown: (e: ReactPointerEvent) => void;
  className?: string;
}

// A thin, transparent splitter between two panes. Invisible at rest, it tints on
// hover and shows the matching resize cursor; the actual drag lives in
// `useDragResize`, which tracks the pointer on `window`.
export function ResizeHandle({ axis, onPointerDown, className = "" }: Props) {
  return (
    // A pointer-only drag affordance (no keyboard semantics — the panes have
    // sensible defaults and the move it offers is purely cosmetic), so it stays
    // out of the a11y tree rather than claiming an interactive role it can't honor.
    <div
      aria-hidden="true"
      onPointerDown={onPointerDown}
      className={[
        "shrink-0 bg-transparent transition-colors hover:bg-primary-300",
        axis === "x" ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize",
        className,
      ].join(" ")}
    />
  );
}
