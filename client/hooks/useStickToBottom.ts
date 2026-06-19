import { useCallback, useEffect, useRef } from "react";

// Keep a scroll region pinned to its bottom edge, robust to content whose height
// settles over several frames. The Timeline and Comments panes render each
// entry's body through a read-only Lexical Markdown editor that populates its DOM
// a microtask *after* mount, and a send also shrinks the multi-line composer back
// to one line — both reflow the scrolled content after the "new entry" effect
// first runs, so a one-shot `scrollTop = scrollHeight` measures the not-yet-grown
// height and stops far short of the newest (multi-line) line.
//
// `pinToBottom()` re-pins on every animation frame until the scroll height holds
// steady (the layout has settled), then stops — capturing the late growth. It is
// only ever called from the host's "new entry / page switch / re-open" effect, so
// the brief re-pin window sits right after the user sends, matching the panes'
// long-standing "newest entry is always shown" behavior.
//
// Usage: spread `scrollRef` onto the scrolling element and call `pinToBottom()`
// from the existing dependency effect.
export function useStickToBottom<T extends HTMLElement>() {
  const scrollRef = useRef<T>(null);
  const rafRef = useRef<number | null>(null);

  const stop = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const pinToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    stop();

    let lastHeight = -1;
    let stableFrames = 0;
    let totalFrames = 0;
    const tick = () => {
      const node = scrollRef.current;
      if (!node) {
        rafRef.current = null;
        return;
      }
      node.scrollTop = node.scrollHeight;
      if (node.scrollHeight === lastHeight) {
        stableFrames += 1;
      } else {
        stableFrames = 0;
        lastHeight = node.scrollHeight;
      }
      // Stop once the height has held for a few frames (content settled), or after
      // a hard cap (~1s at 60fps) so the loop always terminates.
      if (stableFrames < 3 && totalFrames < 60) {
        totalFrames += 1;
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    tick();
  }, [stop]);

  // Cancel any in-flight loop on unmount.
  useEffect(() => stop, [stop]);

  return { scrollRef, pinToBottom };
}
