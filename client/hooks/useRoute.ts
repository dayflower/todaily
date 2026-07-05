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
  /** Whether a history entry exists behind the current one (drives the ‹ button). */
  canGoBack: boolean;
  /** Whether a forward history entry exists ahead (drives the › button). */
  canGoForward: boolean;
}

// --- History-aware hash router --------------------------------------------
// The hash is the single source of truth for the full navigable location —
// including the Main mode (`#/notes` / `#/wiki` / `#/tags`) and Settings
// (`#/settings`), not just the detail overlays — so browser back/forward moves
// through the whole model. We drive back/forward with the native
// `window.history` (so OS/Electron gestures agree) and keep a monotonic index
// in `history.state` (`tdIdx`) purely to compute the ‹ / › button enabled state:
// there is no web API to ask whether a forward entry exists, so we track the
// high-water mark ourselves.

const NAV_EVENT = "todaily:navigate";

// The highest index ever pushed on the current branch (in-memory). A push
// truncates any forward stack, so it resets down to the pushed index. Lost on
// reload — the first render after a reload conservatively reports no forward
// entry, which is correct on a cold start.
let maxIdx = 0;

interface HistoryState {
  tdIdx?: number;
}

function readIdx(): number {
  const s = window.history.state as HistoryState | null;
  return typeof s?.tdIdx === "number" ? s.tdIdx : 0;
}

// Stamp the current entry with an index on first use so `readIdx` has a base to
// count from (the initial entry's state is null until we replace it).
function ensureStamped(): void {
  if (
    typeof (window.history.state as HistoryState | null)?.tdIdx !== "number"
  ) {
    window.history.replaceState({ tdIdx: readIdx() }, "", window.location.hash);
  }
  maxIdx = Math.max(maxIdx, readIdx());
}

export function navigate(hash: string, opts?: { replace?: boolean }) {
  const target = hash || "#/";
  const idx = opts?.replace ? readIdx() : readIdx() + 1;
  const method = opts?.replace ? "replaceState" : "pushState";
  window.history[method]({ tdIdx: idx }, "", target);
  // A push discards the forward stack, so the high-water mark drops to it; a
  // replace keeps whatever forward entries existed.
  maxIdx = opts?.replace ? Math.max(maxIdx, idx) : idx;
  // pushState / replaceState fire neither `hashchange` nor `popstate`, so nudge
  // the subscribers ourselves.
  window.dispatchEvent(new Event(NAV_EVENT));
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

// Tiny hash router so the detail view is a real, back-button-able page. Reads
// the hash + the history index on every navigation (`popstate` for back/forward
// & gestures, our own `NAV_EVENT` for pushState, and `hashchange` as a safety
// net for any stray raw hash write).
function useHashRoute(): {
  hash: string;
  canGoBack: boolean;
  canGoForward: boolean;
} {
  const [state, setState] = useState(() => {
    ensureStamped();
    return {
      hash: window.location.hash,
      canGoBack: readIdx() > 0,
      canGoForward: readIdx() < maxIdx,
    };
  });
  useEffect(() => {
    const onChange = () => {
      maxIdx = Math.max(maxIdx, readIdx());
      setState({
        hash: window.location.hash,
        canGoBack: readIdx() > 0,
        canGoForward: readIdx() < maxIdx,
      });
    };
    window.addEventListener("hashchange", onChange);
    window.addEventListener("popstate", onChange);
    window.addEventListener(NAV_EVENT, onChange);
    return () => {
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener("popstate", onChange);
      window.removeEventListener(NAV_EVENT, onChange);
    };
  }, []);
  return state;
}

// Parse the current hash into the active route + the derived visibility flags
// the renderer branches on. Everything — the overlay routes, the Main mode, and
// the Settings overlay — is derived from the hash, so back/forward restores it
// all. The Rail's highlighted mode goes "shadow" (null) under any overlay route
// or Settings. Pure derivation on top of the hash + history-index subscription.
export function useRoute(): Route {
  const { hash, canGoBack, canGoForward } = useHashRoute();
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
    canGoBack,
    canGoForward,
  };
}
