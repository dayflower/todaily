import { type KeyboardEvent, useState } from "react";

interface Options {
  /** Number of rows the highlight roves over (↑↓ wrap around it). */
  count: number;
  /** Enter — confirm the highlighted row (callers guard an out-of-range index). */
  onConfirm: (index: number) => void;
  /** Escape — dismiss the menu. */
  onCancel: () => void;
  /** Home/End jump to the first/last row. Off for the ParentPicker's filter
   * input, where those keys must keep moving the text caret. */
  homeEnd?: boolean;
  /** Trap Tab inside the menu (a roving menu must not tab away mid-selection).
   * Off when the keys target a text input that may blur-close instead. */
  trapTab?: boolean;
  /** Skip Enter while an IME composition is active (CJK conversion) — for
   * handlers attached to a text input. */
  guardComposing?: boolean;
}

// Roving-highlight keyboard handling for list menus: one highlighted index,
// moved by ↑↓ (wrapping) and Home/End, confirmed by Enter, dismissed by Escape.
// Shared by MenuPill, KebabMenu's submenu and ParentPicker so every menu roves
// the same way; per-menu differences are the flags above.
export function useRovingList({
  count,
  onConfirm,
  onCancel,
  homeEnd = true,
  trapTab = true,
  guardComposing = false,
}: Options) {
  const [highlight, setHighlight] = useState(0);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlight((h) => (h + 1) % count);
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlight((h) => (h - 1 + count) % count);
        break;
      case "Home":
        if (!homeEnd) return;
        e.preventDefault();
        setHighlight(0);
        break;
      case "End":
        if (!homeEnd) return;
        e.preventDefault();
        setHighlight(count - 1);
        break;
      case "Enter":
        if (guardComposing && e.nativeEvent.isComposing) break;
        e.preventDefault();
        onConfirm(highlight);
        break;
      case "Escape":
        e.preventDefault();
        onCancel();
        break;
      case "Tab":
        if (trapTab) e.preventDefault();
        break;
    }
  };

  return { highlight, setHighlight, onKeyDown };
}
