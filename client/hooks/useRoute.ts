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
  /** Whether the standalone Wiki *index* (the `wiki` mode's main view) is on screen. */
  wikiListVisible: boolean;
  /** Whether the cross-cutting Tags *index* (the `tags` mode's main view) is on screen. */
  tagsIndexVisible: boolean;
  /** The mode the Rail highlights — null while any overlay route / Settings is up. */
  railMode: MainMode | null;
}

// Tiny hash router so the detail view is a real, back-button-able page.
function useHashRoute(): string {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

export function navigate(hash: string) {
  window.location.hash = hash;
}

// Parse the current hash into the active route + the derived visibility flags the
// renderer branches on. `mode` and `settingsOpen` are needed because the Wiki /
// Tags *indexes* are main-column modes (not routes) shown only when no overlay
// route is up, and the Rail's highlighted mode goes "shadow" (null) under any
// overlay. Pure derivation — the only state is the hash subscription.
export function useRoute(mode: MainMode, settingsOpen: boolean): Route {
  const hash = useHashRoute();
  const detailId = hash.startsWith("#/item/")
    ? hash.slice("#/item/".length)
    : null;
  // Standalone Wiki page route (SPEC#wiki): `#/wiki/<name>`, name URL-encoded so
  // it survives spaces / punctuation in the hash. The Wiki *index* is not a route
  // — it is the `wiki` main-column mode (the Rail toggle), shown below when no
  // page/detail/dailyTask route is active.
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
  // The Wiki index is showing when `wiki` mode is selected and no overlaying
  // route (a wiki page, item detail, dailyTask, or settings) is active. Drives both
  // the list load (re-runs when returning from a page, picking up new pages) and
  // the render branch below.
  const wikiListVisible =
    mode === "wiki" &&
    !wikiName &&
    !detailId &&
    !dailyTaskId &&
    !tagName &&
    !settingsOpen;
  // The Tags index is showing when `tags` mode is selected and no overlaying
  // route (a tag search page, item / wiki / dailyTask detail, or settings) is up.
  const tagsIndexVisible =
    mode === "tags" &&
    !tagName &&
    !wikiName &&
    !detailId &&
    !dailyTaskId &&
    !settingsOpen;

  // The Rail highlights a mode only when that mode's main view is actually on
  // screen. Any overlaying page (item / wiki / dailyTask detail) or the Settings
  // overlay is "no mode" — all three Rail toggles show unselected (the shadow
  // state). Back returns to the preserved `mode`.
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
    wikiListVisible,
    tagsIndexVisible,
    railMode,
  };
}
