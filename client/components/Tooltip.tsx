import {
  cloneElement,
  type ReactElement,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { type HoverAnchor, useHoverAnchor } from "./useHoverAnchor";

// Hover-intent delay before the tooltip appears (ms).
const OPEN_DELAY = 350;
const GAP = 6;
const EDGE = 8;
// Roughly Tailwind's max-w-xs (20rem) — used to keep the tooltip on screen.
const MAX_W = 320;

// Place the tooltip from the trigger rect. Left-anchoring a right-side trigger
// would force the tip up to MAX_W to the left to keep it on screen (the clamp
// reserves the worst-case width) — anchor to the right edge there so it grows
// leftward by only its real width, mirroring the top/bottom flip below.
function placeTooltip(r: DOMRect): HoverAnchor {
  const x =
    r.left > window.innerWidth - MAX_W - EDGE
      ? { right: Math.max(EDGE, window.innerWidth - r.right) }
      : { left: Math.max(EDGE, r.left) };
  // Flip above when there's little room below the trigger.
  const flip = r.bottom > window.innerHeight - 120;
  return flip
    ? { ...x, bottom: window.innerHeight - r.top + GAP }
    : { ...x, top: r.bottom + GAP };
}

// The subset of an interactive element's props the Tooltip needs to read and
// chain (so wrapping a control never drops its own handlers). A `<button>` /
// `<span>` element is assignable to this shape (all fields optional).
interface TriggerProps {
  "aria-label"?: string;
  onClick?: (e: ReactMouseEvent<HTMLElement>) => void;
  onMouseEnter?: (e: ReactMouseEvent<HTMLElement>) => void;
  onMouseLeave?: (e: ReactMouseEvent<HTMLElement>) => void;
  onFocus?: (e: ReactFocusEvent<HTMLElement>) => void;
  onBlur?: (e: ReactFocusEvent<HTMLElement>) => void;
}

interface Props {
  /**
   * The tooltip text. Doubles as the child's `aria-label` (unless the child
   * sets its own), so the visible hint and the screen-reader name come from one
   * source — no need to repeat `title` + `aria-label` by hand.
   */
  label: string;
  /**
   * Exactly one interactive child (a `<button>` / `<span>`). It is cloned to
   * attach the hover/focus handlers and the `aria-label`; no wrapper element is
   * added, so flex/grid layouts are unaffected.
   */
  children: ReactElement<TriggerProps>;
}

// A small, library-free hover/focus tooltip. Wrap any interactive element:
//   <Tooltip label="Todo board"><button>…</button></Tooltip>
// It replaces the native `title` attribute, which Chromium/Electron renders
// unreliably (long, fixed delay; the hint is reset by the hover-driven class
// swaps these toggles do; suppressed inside the frameless `-webkit-app-region`
// drag strip). Rendered through a portal with fixed positioning so it escapes
// the `overflow` clipping of the board / log scroll containers, mirroring the
// HoverCard popover. The hover-intent / placement / scroll-close core is the
// shared useHoverAnchor.
export function Tooltip({ label, children }: Props) {
  const { anchor, open, close } = useHoverAnchor({
    delay: OPEN_DELAY,
    place: placeTooltip,
  });

  const childProps = children.props;
  const trigger = cloneElement(children, {
    "aria-label": childProps["aria-label"] ?? label,
    onMouseEnter: (e: ReactMouseEvent<HTMLElement>) => {
      childProps.onMouseEnter?.(e);
      open(e.currentTarget);
    },
    onMouseLeave: (e: ReactMouseEvent<HTMLElement>) => {
      childProps.onMouseLeave?.(e);
      close();
    },
    onFocus: (e: ReactFocusEvent<HTMLElement>) => {
      childProps.onFocus?.(e);
      open(e.currentTarget);
    },
    onBlur: (e: ReactFocusEvent<HTMLElement>) => {
      childProps.onBlur?.(e);
      close();
    },
    // A click usually fires an action / re-render that would otherwise leave the
    // tip hanging over the moved-on pointer — dismiss it immediately.
    onClick: (e: ReactMouseEvent<HTMLElement>) => {
      childProps.onClick?.(e);
      close();
    },
  });

  return (
    <>
      {trigger}
      {anchor &&
        createPortal(
          <div
            role="tooltip"
            style={{
              left: anchor.left,
              right: anchor.right,
              top: anchor.top,
              bottom: anchor.bottom,
            }}
            className="animate-fade-in pointer-events-none fixed z-60 max-w-xs rounded-md bg-slate-800 px-2 py-1 text-xs text-white shadow-lg"
          >
            {label}
          </div>,
          document.body,
        )}
    </>
  );
}
