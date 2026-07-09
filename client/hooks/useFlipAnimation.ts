import { useLayoutEffect, useRef } from "react";

// Minimal FLIP list-reorder animation (no dependency, Web Animations API).
//
// Register each list item's element via the returned `ref(key)` factory. On every
// commit whose `signature` changed (the ordered keys joined), we compare each
// still-mounted element's new box to its last-seen box and play the delta as a
// transform — First / Last / Invert / Play — so rows slide to their new positions
// instead of snapping. Elements that appear / disappear simply have no prior /
// next box and are left to the browser's default (fade-less) mount / unmount.
//
// Honors `prefers-reduced-motion`: when the user asked for less motion, the boxes
// are still recorded (so a later change animates from the right place if the
// setting flips) but no animation plays.
export function useFlipAnimation(
  signature: string,
  durationMs = 220,
): (key: string) => (el: HTMLElement | null) => void {
  const els = useRef(new Map<string, HTMLElement>());
  const prev = useRef(new Map<string, DOMRect>());
  // Stable ref callback per key, so an element isn't detached/reattached on every
  // render just because a fresh closure was created.
  const registrars = useRef(
    new Map<string, (el: HTMLElement | null) => void>(),
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `signature` encodes the order; boxes/durationMs are read from refs.
  useLayoutEffect(() => {
    const boxes = new Map<string, DOMRect>();
    for (const [key, el] of els.current)
      boxes.set(key, el.getBoundingClientRect());

    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!reduced) {
      for (const [key, el] of els.current) {
        const before = prev.current.get(key);
        const after = boxes.get(key);
        if (!before || !after) continue; // newly mounted — nothing to invert from
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        if (dx === 0 && dy === 0) continue;
        el.animate(
          [
            { transform: `translate(${dx}px, ${dy}px)` },
            { transform: "translate(0, 0)" },
          ],
          { duration: durationMs, easing: "cubic-bezier(0.2, 0, 0, 1)" },
        );
      }
    }
    prev.current = boxes;
  }, [signature]);

  return (key: string) => {
    let r = registrars.current.get(key);
    if (!r) {
      r = (el: HTMLElement | null) => {
        if (el) els.current.set(key, el);
        else els.current.delete(key);
      };
      registrars.current.set(key, r);
    }
    return r;
  };
}
