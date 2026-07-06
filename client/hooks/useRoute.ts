import { useEffect, useState } from "react";
import type { MainMode } from "../domain/types";

export interface Route {
  hash: string;
  /** `#/item/<id>` — the Task detail route id, or null. */
  detailId: string | null;
  /** `#/wiki/<name>` — the standalone Wiki page name (URL-decoded), or null. */
  wikiName: string | null;
  /** `#/daily-task/<id>` — the Daily task notes route id (plain hqid7), or null. */
  dailyTaskId: string | null;
  /** `#/tag/<name>` — the cross-cutting tag-search name (URL-decoded), or null. */
  tagName: string | null;
  /** Whether the Settings overlay (`#/settings`) is on screen. */
  settingsOpen: boolean;
  /** The Main-column mode, derived from the hash (defaults to `todo`). */
  mode: MainMode;
  /** Whether the standalone Wiki *index* (`#/wiki`) is on screen. */
  wikiListVisible: boolean;
  /** Whether the cross-cutting Tags *index* (`#/tags`) is on screen. */
  tagsIndexVisible: boolean;
  /** The mode the Rail highlights — null while any overlay route / Settings is up. */
  railMode: MainMode | null;
}

// --- Hash router ----------------------------------------------------------
// The hash is the single source of truth for the full navigable location —
// including the Main mode (`#/notes` / `#/wiki` / `#/tags`) and Settings
// (`#/settings`), not just the detail overlays — so browser back/forward moves
// through the whole model. Back/forward is driven by the native `window.history`
// (so OS/Electron gestures agree); whether a back/forward entry EXISTS (the ‹ / ›
// button enabled state) is answered authoritatively by the Electron main process
// from the webContents session history and pushed to the renderer as a
// `HistoryState` (see `store.onHistoryState`) — the browser has no API to query
// the forward stack itself.

export function navigate(hash: string) {
  // Assigning the hash creates a session-history entry (a same-document nav) and
  // fires `hashchange`, which `useHashRoute` below listens for. Navigating to the
  // current hash is a no-op (no duplicate entry), which is what we want.
  window.location.hash = hash || "#/";
}

export function goBack() {
  window.history.back();
}

export function goForward() {
  window.history.forward();
}

/** The base hash for a Main mode (the Rail's mode toggle targets). */
export function hashForMode(mode: MainMode): string {
  switch (mode) {
    case "notes":
      return "#/notes";
    case "wiki":
      return "#/wiki";
    case "tags":
      return "#/tags";
    default:
      return "#/";
  }
}

// Tiny hash router so the detail view is a real, back-button-able page. Tracks
// the hash on every navigation: `hashchange` for our own `navigate` (and any
// stray hash write), `popstate` for back/forward & OS/Electron gestures.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    window.addEventListener("popstate", onChange);
    return () => {
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener("popstate", onChange);
    };
  }, []);
  return hash;
}

// Parse the current hash into the active route + the derived visibility flags
// the renderer branches on. Everything — the overlay routes, the Main mode, and
// the Settings overlay — is derived from the hash, so back/forward restores it
// all. The Rail's highlighted mode goes "shadow" (null) under any overlay route
// or Settings. The ‹ / › enabled state is NOT here — it comes from the main
// process via `store.onHistoryState` (see useTodaylyData).
export function useRoute(): Route {
  const hash = useHashRoute();
  const detailId = hash.startsWith("#/item/")
    ? hash.slice("#/item/".length)
    : null;
  // Standalone Wiki page route (SPEC#wiki): `#/wiki/<name>`, name URL-encoded so
  // it survives spaces / punctuation in the hash. Distinct from the Wiki *index*
  // (`#/wiki`, no trailing name — see `wikiListVisible`).
  const wikiName = hash.startsWith("#/wiki/")
    ? decodeURIComponent(hash.slice("#/wiki/".length)) || null
    : null;
  // Daily task notes route (`#/daily-task/<id>`); the id is plain (hqid7 Base58).
  const dailyTaskId = hash.startsWith("#/daily-task/")
    ? hash.slice("#/daily-task/".length)
    : null;
  // Cross-cutting tag search route (SPEC#tags): `#/tag/<name>`, name URL-encoded
  // (clicking a `#foo` token in any editor routes here, MarkdownEditor default).
  const tagName = hash.startsWith("#/tag/")
    ? decodeURIComponent(hash.slice("#/tag/".length)) || null
    : null;
  // Settings is a route now (`#/settings`), so it sits on the history stack like
  // any page — opening / closing it is back/forward-navigable.
  const settingsOpen = hash === "#/settings";

  // The Main mode, derived from the hash. The overlay routes above don't encode
  // a mode (they fully replace the column); the mode the user returns to is
  // whatever the previous history entry was. A bare / unknown hash is the Todo
  // board.
  const mode: MainMode =
    hash === "#/notes"
      ? "notes"
      : hash === "#/wiki"
        ? "wiki"
        : hash === "#/tags"
          ? "tags"
          : "todo";

  // The index views are their own hashes (no overlay route can be up at the same
  // hash, so no extra guarding is needed).
  const wikiListVisible = hash === "#/wiki";
  const tagsIndexVisible = hash === "#/tags";

  // The Rail highlights a mode only when that mode's main view is actually on
  // screen. Any overlaying page (item / wiki / dailyTask / tag detail) or the
  // Settings overlay is "no mode" — all Rail toggles show unselected (the shadow
  // state).
  const railMode: MainMode | null =
    detailId || wikiName || dailyTaskId || tagName || settingsOpen
      ? null
      : mode;

  return {
    hash,
    detailId,
    wikiName,
    dailyTaskId,
    tagName,
    settingsOpen,
    mode,
    wikiListVisible,
    tagsIndexVisible,
    railMode,
  };
}
