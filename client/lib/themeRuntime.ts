// DOM-side runtime for the color themes (kept apart from `themes.ts`, which is
// pure so the Node build can import `ThemeId` from it). Sets the `data-theme`
// attribute on <html> — the hook the CSS variable overrides key off
// (client/index.css) — and caches the choice for the next launch.

import { DEFAULT_THEME, resolveTheme, type ThemeId } from "./themes";

// localStorage cache of the last-applied theme, so the window paints in the right
// colors on the next launch before the async settings load resolves (avoids a
// one-frame flash of the default theme). The settings file remains the source of
// truth; this is only a startup hint.
const THEME_STORAGE_KEY = "todaily.theme";

// Set the document's theme and refresh the startup cache. Safe to call before
// React mounts.
export function applyTheme(theme: ThemeId): void {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private-mode / disabled storage — the cache is best-effort.
  }
}

// The cached theme for the pre-mount paint, narrowed to a known id.
export function cachedTheme(): ThemeId {
  try {
    return resolveTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}
