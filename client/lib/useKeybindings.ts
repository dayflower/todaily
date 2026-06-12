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

export function useKeybindings({ onAction, onBack }: Options): void {
  const ref = useRef({ onAction, onBack });
  ref.current = { onAction, onBack };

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
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
