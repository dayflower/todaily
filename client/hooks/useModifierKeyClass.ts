import { useEffect } from "react";

// Toggle a global `mod-key` class on <html> while a link-activation modifier
// (Cmd on macOS, Ctrl elsewhere) is held. CSS can't read modifier state, so
// this is the hook the auto-link hover cursor relies on: only while the class
// is present does `.mod-key .md-auto-link:hover` switch to a pointer, hinting
// that cmd/ctrl+click opens the URL (the rest of the time a click edits text;
// see MarkdownAutoLinkPlugin). Mounted once at the app root.
export function useModifierKeyClass(): void {
  useEffect(() => {
    const root = document.documentElement;
    const sync = (active: boolean) => {
      root.classList.toggle("mod-key", active);
    };
    const onKey = (e: KeyboardEvent) => sync(e.metaKey || e.ctrlKey);
    // Clear on blur: a keyup that lands while the window is unfocused (e.g. the
    // user cmd-tabs away) would otherwise leave the class stuck on.
    const onBlur = () => sync(false);

    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      root.classList.remove("mod-key");
    };
  }, []);
}
