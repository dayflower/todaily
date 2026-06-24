import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useRef,
  useState,
} from "react";

interface Options {
  /** localStorage key the size is persisted under. */
  storageKey: string;
  /** Default size (px) used when nothing is stored. */
  fallback: number;
  /** Drag axis: "x" resizes width, "y" resizes height. */
  axis: "x" | "y";
  /** Lower clamp (px). */
  min: number;
  /** Upper clamp (px), or a thunk for viewport-dependent caps. */
  max?: number | (() => number);
  /**
   * Drag direction sign. +1 (default): moving the pointer in the +axis
   * direction grows the pane. -1: for a pane anchored to the right/bottom edge,
   * where moving the pointer toward the pane (left/up) grows it.
   */
  sign?: 1 | -1;
}

interface Resizable {
  size: number;
  onPointerDown: (e: ReactPointerEvent) => void;
  /**
   * Programmatically set the size (clamped to [min, max] and persisted), for
   * code that wants to force a pane to a sensible size — e.g. End of day opening
   * the Timeline pane to a usable height.
   */
  setSize: (next: number) => void;
}

// A pointer-driven resize handle backing one persisted pane size. Reads the
// initial size from localStorage (falling back to `fallback`), tracks a drag on
// `window` (so the pointer can leave the thin handle), clamps to [min, max], and
// persists the final size only on pointer-up. Used for the Daily tasks pane width
// and the TODO board height (pane boundaries; the Rail width and Composer height
// stay fixed per the layout constraints).
export function useDragResize({
  storageKey,
  fallback,
  axis,
  min,
  max,
  sign = 1,
}: Options): Resizable {
  const [size, setSizeState] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const n = raw == null ? Number.NaN : Number(raw);
      return Number.isFinite(n) ? n : fallback;
    } catch {
      return fallback;
    }
  });

  // Mirror the size so pointer-up can persist the latest value without a stale
  // closure (the move handler updates both state and ref).
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      e.preventDefault();
      const startPos = axis === "x" ? e.clientX : e.clientY;
      const startSize = sizeRef.current;

      const onMove = (ev: PointerEvent) => {
        const pos = axis === "x" ? ev.clientX : ev.clientY;
        const delta = (pos - startPos) * sign;
        const cap = typeof max === "function" ? max() : max;
        let next = startSize + delta;
        if (next < min) next = min;
        if (cap != null && next > cap) next = cap;
        sizeRef.current = next;
        setSizeState(next);
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        try {
          localStorage.setItem(storageKey, String(sizeRef.current));
        } catch {
          // ignore persistence failures (private mode, quota, etc.)
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      document.body.style.cursor = axis === "x" ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";
    },
    [axis, max, min, sign, storageKey],
  );

  // Set the size directly (same clamp + persist as a drag), for programmatic
  // callers that want to force a sensible size.
  const setSize = useCallback(
    (next: number) => {
      const cap = typeof max === "function" ? max() : max;
      let n = next;
      if (n < min) n = min;
      if (cap != null && n > cap) n = cap;
      sizeRef.current = n;
      setSizeState(n);
      try {
        localStorage.setItem(storageKey, String(n));
      } catch {
        // ignore persistence failures (private mode, quota, etc.)
      }
    },
    [max, min, storageKey],
  );

  return { size, onPointerDown, setSize };
}
