import { useCallback, useEffect, useRef, useState } from "react";

// Fixed-position coords for a portaled hover popover, derived from the trigger
// rect. Exactly one of left / right and one of top / bottom is set, so the
// popover can flip above the trigger (or grow leftward from a right-edge
// anchor) instead of overflowing the viewport.
export interface HoverAnchor {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

interface Options {
  /** Hover-intent delay before the popover appears (ms). */
  delay: number;
  /** Compute the anchor from the trigger's rect once the delay elapses; return
   * null to skip opening (e.g. HoverCard's `whenTruncated` guard). */
  place: (rect: DOMRect, el: HTMLElement) => HoverAnchor | null;
}

// The hover-intent + placement + dismissal core shared by Tooltip and the
// HoverCard popover: open after a short delay so nothing flashes on a pointer
// just passing through, place `fixed` from the trigger rect (per the caller's
// `place`), and close on any scroll — a fixed popover would drift away from
// its trigger once a container scrolls. The pending open timer is cleared on
// re-enter, on close and on unmount.
export function useHoverAnchor({ delay, place }: Options) {
  const [anchor, setAnchor] = useState<HoverAnchor | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const close = useCallback(() => {
    clearTimer();
    setAnchor(null);
  }, [clearTimer]);

  // Open after the hover-intent delay. The trigger element is captured by the
  // caller (from the event or a ref), so no ref is threaded here.
  const open = useCallback(
    (el: HTMLElement) => {
      clearTimer();
      timer.current = setTimeout(() => {
        if (!el.isConnected) return;
        const a = place(el.getBoundingClientRect(), el);
        if (a) setAnchor(a);
      }, delay);
    },
    [clearTimer, delay, place],
  );

  // Clear any pending open timer on unmount.
  useEffect(() => clearTimer, [clearTimer]);

  // Close on any scroll while open (capture catches inner scroll containers,
  // not just the window).
  useEffect(() => {
    if (!anchor) return;
    window.addEventListener("scroll", close, true);
    return () => window.removeEventListener("scroll", close, true);
  }, [anchor, close]);

  return { anchor, open, close };
}
