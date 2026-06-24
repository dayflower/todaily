import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useState,
} from "react";
import type { TodoItem, WikiPage as WikiPageModel } from "../domain/types";
import { store } from "../store";
import type {
  AppSettings,
  ArchivedRef,
  TagCount,
  TagSearchResult,
  WikiRef,
} from "../store/types";

interface Params {
  detailId: string | null;
  wikiName: string | null;
  tagName: string | null;
  tagsIndexVisible: boolean;
  wikiListVisible: boolean;
  settingsOpen: boolean;
  archived: boolean;
  /** Active items — the archived-detail loader skips ids already in this set. */
  items: TodoItem[];
  notify: (text: string, tone?: "info" | "error") => void;
}

export interface LazyRouteData {
  // Archived index + on-demand archived item detail. `setArchivedRefs` is
  // exposed for the optimistic row-drop in the restore mutator in App.
  archivedRefs: ArchivedRef[];
  setArchivedRefs: Dispatch<SetStateAction<ArchivedRef[]>>;
  refreshArchived: () => Promise<void>;
  archivedDetail: TodoItem | null;
  // Standalone Wiki page (route) — `setWikiPage` is exposed for the optimistic
  // save mutators in App.
  wikiPage: WikiPageModel | null;
  setWikiPage: Dispatch<SetStateAction<WikiPageModel | null>>;
  wikiLoading: boolean;
  // Cross-cutting tag search (route).
  tagResult: TagSearchResult | null;
  tagLoading: boolean;
  // Tags index (mode).
  tagList: TagCount[];
  tagListLoading: boolean;
  // Wiki index (mode) — `setWikiList` is exposed for the optimistic delete in App.
  wikiList: WikiRef[];
  setWikiList: Dispatch<SetStateAction<WikiRef[]>>;
  wikiListLoading: boolean;
  refreshWikiList: () => Promise<void>;
  // Settings — `setSettings` is exposed for the Composer key derivation in App;
  // the settings mutators (which reconcile via `setSettings`) live here too.
  settings: AppSettings | null;
  setSettings: Dispatch<SetStateAction<AppSettings | null>>;
  settingsLoading: boolean;
  /** Pick the vault folder (takes effect next launch); reconciles + toasts. */
  changeVault: () => void;
  /** Persist a renderer-owned settings patch (applies immediately). */
  updateSettings: (patch: Partial<AppSettings>) => void;
  /** Pick the slash-commands directory (applies immediately). */
  changeCommandsDir: () => void;
}

// All the on-demand store reads that hang off a route or a mode's visibility
// (SPEC#wiki / SPEC#tags): the archived index
// + an archived item's detail, the standalone Wiki page, the tag-search results,
// the Tags / Wiki indexes, and the Settings contents. This hook owns the state
// and the loaders; the Wiki write mutators (which call `store.save*` and
// reconcile via `setWikiPage` / `setWikiList`) stay in App, so those setters are
// returned. The settings mutators are the exception — they reconcile only via
// the local `setSettings`, so they live here alongside the state they own.
export function useLazyRouteData({
  detailId,
  wikiName,
  tagName,
  tagsIndexVisible,
  wikiListVisible,
  settingsOpen,
  archived,
  items,
  notify,
}: Params): LazyRouteData {
  const [archivedRefs, setArchivedRefs] = useState<ArchivedRef[]>([]);
  const [archivedDetail, setArchivedDetail] = useState<TodoItem | null>(null);
  const [wikiPage, setWikiPage] = useState<WikiPageModel | null>(null);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiList, setWikiList] = useState<WikiRef[]>([]);
  const [wikiListLoading, setWikiListLoading] = useState(false);
  const [tagResult, setTagResult] = useState<TagSearchResult | null>(null);
  const [tagLoading, setTagLoading] = useState(false);
  const [tagList, setTagList] = useState<TagCount[]>([]);
  const [tagListLoading, setTagListLoading] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);

  // Reload the archived index rows. Cheap; called on
  // entering the Archived view and after end-of-day archives new items.
  const refreshArchived = useCallback(
    () =>
      store
        .archivedRefs()
        .then(setArchivedRefs)
        .catch((err) => console.error("Todaily: archived load failed", err)),
    [],
  );

  // Load the archived index when the Archived view opens (Phase 6). Re-runs on
  // toggling into the view; restore/EOD update the rows alongside their refresh.
  useEffect(() => {
    if (archived) void refreshArchived();
  }, [archived, refreshArchived]);

  // When the detail route points at an item not in `items`, it is an archived
  // item — fetch its full content from the file tree (read-only DetailPage).
  // Cleared otherwise so a stale archived detail never lingers.
  useEffect(() => {
    if (!detailId || items.some((x) => x.id === detailId)) {
      setArchivedDetail(null);
      return;
    }
    let alive = true;
    store
      .getArchived(detailId)
      .then((it) => {
        if (alive) setArchivedDetail(it);
      })
      .catch((err) =>
        console.error("Todaily: archived detail load failed", err),
      );
    return () => {
      alive = false;
    };
  }, [detailId, items]);

  // Load the standalone Wiki page for the active `#/wiki/:name` route (SPEC
  // SPEC#wiki). A page that doesn't exist yet resolves to `null` — the editor opens
  // empty and `saveWiki` creates it on first edit (Obsidian-style).
  useEffect(() => {
    if (!wikiName) {
      setWikiPage(null);
      setWikiLoading(false);
      return;
    }
    let alive = true;
    setWikiLoading(true);
    store
      .getWiki(wikiName)
      .then((page) => {
        if (!alive) return;
        setWikiPage(page);
        setWikiLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: wiki load failed", err);
        setWikiLoading(false);
        notify("Failed to load the wiki page.", "error");
      });
    return () => {
      alive = false;
    };
  }, [wikiName, notify]);

  // Load cross-cutting tag-search results for the active `#/tag/:name` route
  // (SPEC#tags). Re-runs whenever the tag changes; cleared when the route leaves
  // so a stale result never flashes on the next open.
  useEffect(() => {
    if (!tagName) {
      setTagResult(null);
      setTagLoading(false);
      return;
    }
    let alive = true;
    setTagLoading(true);
    store
      .searchTag(tagName)
      .then((res) => {
        if (!alive) return;
        setTagResult(res);
        setTagLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: tag search failed", err);
        setTagLoading(false);
        notify("Failed to search the tag.", "error");
      });
    return () => {
      alive = false;
    };
  }, [tagName, notify]);

  // Load the Tags index when its mode becomes visible (SPEC#tags). Re-runs when
  // returning from a tag search page, so newly-added tags show up.
  useEffect(() => {
    if (!tagsIndexVisible) return;
    let alive = true;
    setTagListLoading(true);
    store
      .listTags()
      .then((rows) => {
        if (!alive) return;
        setTagList(rows);
        setTagListLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: tag list load failed", err);
        setTagListLoading(false);
        notify("Failed to load the tag list.", "error");
      });
    return () => {
      alive = false;
    };
  }, [tagsIndexVisible, notify]);

  // Re-pull the Wiki index (cheap names + mtime scan). Used by the index load
  // effect and after a create/delete from the list.
  const refreshWikiList = useCallback(
    () =>
      store
        .listWiki()
        .then(setWikiList)
        .catch((err) => console.error("Todaily: wiki list load failed", err)),
    [],
  );

  // Load the Wiki index when its mode becomes visible (SPEC#wiki). Re-runs when
  // returning from a wiki page (so a just-created page shows up); create/delete
  // also refresh the rows alongside their action.
  useEffect(() => {
    if (!wikiListVisible) return;
    let alive = true;
    setWikiListLoading(true);
    store
      .listWiki()
      .then((rows) => {
        if (!alive) return;
        setWikiList(rows);
        setWikiListLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: wiki list load failed", err);
        setWikiListLoading(false);
        notify("Failed to load the wiki list.", "error");
      });
    return () => {
      alive = false;
    };
  }, [wikiListVisible, notify]);

  // Load settings once on mount so the Composer's send/newline assignment
  // (`enterToSend`) is known before the Settings modal is ever opened. The
  // modal-open effect below re-fetches to reflect external edits.
  useEffect(() => {
    let alive = true;
    store.getSettings().then((s) => {
      if (alive) setSettings(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Load settings when the modal opens (Phase 5.1). Re-fetched on each open so
  // the dialog reflects an externally edited `settings.json`.
  useEffect(() => {
    if (!settingsOpen) return;
    let alive = true;
    setSettingsLoading(true);
    store
      .getSettings()
      .then((s) => {
        if (!alive) return;
        setSettings(s);
        setSettingsLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        console.error("Todaily: settings load failed", err);
        setSettingsLoading(false);
        notify("Failed to load settings.", "error");
      });
    return () => {
      alive = false;
    };
  }, [settingsOpen, notify]);

  // Pick the vault folder from the settings page. The change takes effect on the
  // next launch (the main process binds the vault at boot), so the toast says
  // so. A no-op in modes without a filesystem.
  const changeVault = useCallback(() => {
    store
      .setVaultRoot()
      .then((next) => {
        setSettings(next);
        if (next.vaultRoot) {
          notify(`Vault folder set to ${next.vaultRoot} (restart to apply).`);
        }
      })
      .catch((err) => {
        console.error("Todaily: set vault root failed", err);
        notify("Could not change the vault folder.", "error");
      });
  }, [notify]);

  // Persist a renderer-owned settings patch (e.g. the Enter key assignment).
  // Unlike the vault root this applies immediately, so we just store the merged
  // result back into local state.
  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      store
        .updateSettings(patch)
        .then(setSettings)
        .catch((err) => {
          console.error("Todaily: update settings failed", err);
          notify("Could not save the setting.", "error");
        });
    },
    [notify],
  );

  // Pick the slash-commands directory from the settings page (SPEC#commands).
  // Unlike the vault root this applies immediately (the main process re-reads the
  // directory per command), so just store the merged result back.
  const changeCommandsDir = useCallback(() => {
    store
      .setCommandsDir()
      .then(setSettings)
      .catch((err) => {
        console.error("Todaily: set commands dir failed", err);
        notify("Could not change the commands folder.", "error");
      });
  }, [notify]);

  return {
    archivedRefs,
    setArchivedRefs,
    refreshArchived,
    archivedDetail,
    wikiPage,
    setWikiPage,
    wikiLoading,
    tagResult,
    tagLoading,
    tagList,
    tagListLoading,
    wikiList,
    setWikiList,
    wikiListLoading,
    refreshWikiList,
    settings,
    setSettings,
    settingsLoading,
    changeVault,
    updateSettings,
    changeCommandsDir,
  };
}
