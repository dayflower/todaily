import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

// Fixed-position coords for a portaled menu, derived from the trigger rect.
// Anchored from whichever viewport edge keeps the menu on-screen.
type MenuPos = {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
};

// Shared open/position/dismiss logic for click-to-open menus that must render
// through a portal. Anchoring the menu `fixed` to the trigger's rect (instead
// of `absolute` inside the row) is the only way it escapes the `overflow`
// clipping of whatever scroll container it lives in — the board body, the log —
// which would otherwise crop the dropdown. Used by KebabMenu and MenuPill so
// every row dropdown (status / horizon / size / overflow) behaves the same.
export function useAnchoredMenu(align: "left" | "right" = "left") {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Place the menu from the trigger rect: drop down by default, flip up when the
  // trigger sits near the viewport bottom; anchor to the right/left edge per
  // `align` so the menu stays within the window.
  const place = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const openUp = window.innerHeight - r.bottom < 220;
    setPos({
      ...(openUp
        ? { bottom: window.innerHeight - r.top + 4 }
        : { top: r.bottom + 4 }),
      ...(align === "right"
        ? { right: window.innerWidth - r.right }
        : { left: r.left }),
    });
  }, [align]);

  useEffect(() => {
    if (!open) return;
    place();
    // Click outside the trigger and the portaled menu closes it.
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    // Keep the fixed menu glued to the trigger as the board/log scrolls
    // (capture catches inner scroll containers, not just the window).
    const onScrollResize = () => place();
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("scroll", onScrollResize, true);
    window.addEventListener("resize", onScrollResize);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("scroll", onScrollResize, true);
      window.removeEventListener("resize", onScrollResize);
    };
  }, [open, place]);

  // Spread onto the portaled menu container; `pos` is null until first placed.
  const menuStyle: CSSProperties = { position: "fixed", ...pos };

  return { open, setOpen, pos, triggerRef, menuRef, menuStyle };
}
