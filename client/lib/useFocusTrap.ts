import { type RefObject, useEffect } from "react";

// The selector for focusable descendants — the standard interactive elements
// plus anything explicitly tab-stopped (`tabindex >= 0`). `tabindex="-1"` nodes
// are programmatically focusable but skipped in the Tab order, so excluded.
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * Trap keyboard focus inside `ref` while `active` (PLAN-KEYBOARD §5.4). On
 * activation it moves focus into the container (the first focusable, or the
 * container itself), wraps Tab / Shift+Tab around the focusable edges so it
 * can't escape, and restores focus to whatever was focused before on teardown.
 * Used by the modal-style overlays (ShortcutHelp, SettingsScreen); popovers
 * trap their own Tab inline (MenuPill). `Escape`-to-close stays with the
 * overlay / App's global back handler — this only governs Tab.
 *
 * The container should carry `tabIndex={-1}` so it can hold focus as the
 * fallback when it has no focusable children yet (e.g. mid-load).
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active = true,
): void {
  useEffect(() => {
    if (!active) return;
    const container = ref.current;
    if (!container) return;
    // Remember the opener so focus returns to it when the overlay closes.
    const opener = document.activeElement as HTMLElement | null;

    // The visible, tabbable descendants right now (recomputed per Tab so it
    // tracks content that mounts/unmounts while the overlay is open).
    const focusable = (): HTMLElement[] =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    // Pull focus in if it isn't already inside the trap.
    if (!container.contains(document.activeElement)) {
      (focusable()[0] ?? container).focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) {
        // Nothing tabbable — keep focus on the container.
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey) {
        if (current === first || !container.contains(current)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (current === last || !container.contains(current)) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    container.addEventListener("keydown", onKeyDown);
    return () => {
      container.removeEventListener("keydown", onKeyDown);
      opener?.focus?.({ preventScroll: true });
    };
  }, [ref, active]);
}
