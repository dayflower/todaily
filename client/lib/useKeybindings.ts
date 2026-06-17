import { useEffect, useRef } from "react";
import { isMacPlatform, matchesCombo, SHORTCUTS } from "./shortcuts";

interface Options {
  /** Run a matched shortcut by its action id (see `ShortcutId`). */
  onAction: (id: string) => void;
  /**
   * Handle `Escape` (close / go back). Return `true` if something was closed so
   * the hook can `preventDefault`; return `false` to let the event pass through.
   * Only called when focus is NOT in a text field, so inline-edit Escape stays
   * with its own component.
   */
  onBack: () => boolean;
  /**
   * Layer-2 single-key cursor commands. Invoked only after the
   * Layer-1 (modifier) combos fail to match, the event carries no ⌘/Ctrl/Alt,
   * and focus is NOT in a text field. Return `true` if it consumed the key so
   * the hook can `preventDefault` (arrows must not scroll, bare letters must not
   * type). Optional — absent until a surface opts into a cursor.
   */
  onItemKey?: (e: KeyboardEvent) => boolean;
  /**
   * Pane cycling: `Tab` / `Shift+Tab` move the keyboard
   * region across the visible panes. Unlike the other Layer-2 keys this fires
   * even when focus is in an editor — handled in the capture phase so it beats
   * the editor's own Tab handling — because the auto-focused composer would
   * otherwise make pane switching impossible. `dir` is +1 (Tab) / -1 (Shift+Tab).
   * Return `true` if it switched (so the hook can swallow the Tab); `false` to
   * let Tab behave normally (e.g. nowhere to cycle, or inside a form). The
   * handler is responsible for blurring the editor so the next single key lands.
   */
  onPaneSwitch?: (dir: 1 | -1) => boolean;
}

// Is the event target a text-entry surface? Single-key Escape-to-back must not
// hijack an inline rename / editor Escape, and (defensively) we never want to
// fire while the user is mid-edit in a field that owns its own keys.
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable
  );
}

// One window-level keydown listener for the Layer-1 (modifier-based) shortcuts
// plus Escape-to-back. Modifier combos fire anywhere — including inside the
// Lexical editors — because they always carry ⌘/Ctrl, so there's no need to
// guard on focus. The latest callbacks are read through a ref so the listener
// binds once and never churns as App re-renders.
// `navigator.keyboard` (Keyboard Map API) isn't in the DOM lib types yet.
interface KeyboardLayoutNavigator {
  keyboard?: EventTarget & {
    getLayoutMap?: () => Promise<Map<string, string>>;
  };
}

export function useKeybindings({
  onAction,
  onBack,
  onItemKey,
  onPaneSwitch,
}: Options): void {
  const ref = useRef({ onAction, onBack, onItemKey, onPaneSwitch });
  ref.current = { onAction, onBack, onItemKey, onPaneSwitch };

  // The current layout's `code` → produced-character map. Lets punctuation
  // combos (⌘[ / ⌘]) match by the physical key that *produces* `[` in this
  // layout, independent of `e.key` — which a non-US layout or an active IME
  // mangles. `null` until resolved (or where the API is unavailable).
  const layoutMapRef = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    const nav = navigator as Navigator & KeyboardLayoutNavigator;
    const load = () => {
      nav.keyboard
        ?.getLayoutMap?.()
        .then((m) => {
          layoutMapRef.current = m;
        })
        .catch(() => {
          // Keyboard Map API unavailable / blocked — fall back to e.key.
        });
    };
    load();
    // The map can change when the OS layout switches.
    nav.keyboard?.addEventListener?.("layoutchange", load);
    // `getLayoutMap()` can reject if the document isn't focused yet at mount;
    // retry once focus arrives so the very first keystrokes still resolve.
    const onFocus = () => {
      if (!layoutMapRef.current) load();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      nav.keyboard?.removeEventListener?.("layoutchange", load);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    const isMac = isMacPlatform();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      // Escape → close / go back, but only when not editing text (so inline
      // editors keep their own Escape).
      if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isEditableTarget(e.target)) return;
        if (ref.current.onBack()) e.preventDefault();
        return;
      }

      const layoutChar = e.code ? layoutMapRef.current?.get(e.code) : undefined;
      for (const def of SHORTCUTS) {
        if (def.manual) continue;
        if (matchesCombo(e, def.combo, isMac, layoutChar)) {
          e.preventDefault();
          ref.current.onAction(def.id);
          return;
        }
      }

      // Layer 2: unmodified single-key cursor commands. They
      // fire only outside text fields (so the inline editors / composer keep
      // their keys) and never carry the platform modifiers (those are Layer 1),
      // letting Shift-bearing combos like `*` / `#` / Shift+Enter still through.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (ref.current.onItemKey?.(e)) e.preventDefault();
    };

    // Pane cycling (Phase C) runs in the CAPTURE phase so `Tab` switches panes
    // even while the auto-focused composer (or another editor) holds focus —
    // beating both the editor's own Tab handling and the `defaultPrevented`
    // guard above. Only Tab without the platform modifiers; the handler decides
    // whether there's anywhere to cycle (else Tab stays normal, e.g. in forms).
    const onTabCapture = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
      // Stand down mid-IME-composition: while a Japanese (etc.) conversion is
      // active, Tab selects a candidate and must stay with the IME — cycling
      // panes here would yank focus out of the editor mid-conversion.
      if (e.isComposing || e.keyCode === 229) return;
      if (ref.current.onPaneSwitch?.(e.shiftKey ? -1 : 1)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onTabCapture, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onTabCapture, true);
    };
  }, []);
}
