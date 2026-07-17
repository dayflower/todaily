import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useState,
} from "react";
import type { ConfirmFn } from "../contexts/ConfirmContext";
import type { Horizon } from "../domain/types";
import { store } from "../store";
import type { ArchivedRef, ExportSummary } from "../store/types";
import { navigate } from "./useRoute";

interface Params {
  /** Re-pull the full dataset (items + timeline + session) from the store. */
  refresh: () => Promise<void>;
  /** Re-pull the archived index (useLazyRouteData). */
  refreshArchived: () => Promise<void> | void;
  /** Optimistically drop / restore archived index rows (useLazyRouteData). */
  setArchivedRefs: Dispatch<SetStateAction<ArchivedRef[]>>;
  /** The active detail route's item id — a restored item leaves its read-only page. */
  detailId: string | null;
  /** Move an item back onto an active horizon (the data hook's mutator). */
  changeHorizon: (id: string, horizon: Horizon) => void;
  notify: (text: string, tone?: "info" | "error") => void;
  confirm: ConfirmFn;
  /** Reveal the Sub pane (persisted) so the post-EOD greeting shows. */
  setSubPaneCollapsed: (collapsed: boolean) => void;
  /** Force the Sub pane to a usable height for the post-EOD wrap-up. */
  setSubPaneSize: (px: number) => void;
}

export interface WorkdayFlows {
  /** Restore an archived item from the file tree back onto the board. */
  restoreItem: (id: string) => void;
  /** Restore a Cold item to the visible board (a horizon change to Someday). */
  restoreCold: (id: string) => void;
  endOfDay: () => void;
  undoEndOfDay: () => Promise<void>;
  startDay: () => Promise<void>;
  /** The summary the most recent EOD returned, for the post-EOD greeting. */
  lastEodSummary: ExportSummary | null;
}

// The workday + restore flows, lifted out of App so it stays the wiring layer
// (mirrors useWikiPage / useCommands): they touch the archived index + UI
// choreography alongside the data layer's `refresh`, so App hands in that
// wiring and keeps ownership of the panes the flows choreograph.
export function useWorkdayFlows({
  refresh,
  refreshArchived,
  setArchivedRefs,
  detailId,
  changeHorizon,
  notify,
  confirm,
  setSubPaneCollapsed,
  setSubPaneSize,
}: Params): WorkdayFlows {
  // The summary the most recent EOD returned (worked time + "what you got done
  // today" stats), for the post-EOD greeting. Set on EOD, cleared on undo /
  // start-day. `null` in no-vault modes (and before any EOD this session).
  const [lastEodSummary, setLastEodSummary] = useState<ExportSummary | null>(
    null,
  );

  // Restore an archived item from the file tree back onto the board (lands on
  // Someday, SPEC#persistence). The store removes its `archived.md` row and pushes it into
  // `items`; we drop its index row locally and refresh the board + timeline. If
  // we were viewing its (read-only) detail, leave the detail route — it's now an
  // active item. Archiving is end-of-day only (no per-item archive, SPEC#persistence).
  const restoreItem = useCallback(
    (id: string) => {
      setArchivedRefs((prev) => prev.filter((r) => r.id !== id));
      store
        .restore(id)
        .then(() => {
          if (detailId === id) navigate("#/");
          return refresh();
        })
        .catch((err) => {
          console.error("Todaily: restore failed", err);
          notify("Restore failed.", "error");
          void refreshArchived();
        });
    },
    [detailId, refresh, notify, refreshArchived, setArchivedRefs],
  );

  // Restore a Cold item to the visible board. Cold is an ordinary active horizon
  // (the item already lives in `items`), so this is just a horizon change back to
  // Someday — a neutral re-triage horizon, mirroring the archived restore target
  // (SPEC#status-and-horizon). No file/index work: the Cold view is restore-only
  // but the data is live.
  const restoreCold = useCallback(
    (id: string) => changeHorizon(id, "someday"),
    [changeHorizon],
  );

  // Manual end-of-day (SPEC#timeline / SPEC#timeline / SPEC#layout): one
  // call mirrors today's items to per-item files, exports the day's notes +
  // curated events to the daily Markdown file, archives all done items into the
  // file tree, and clears the day's logs + events. Main also broadcasts
  // store-changed (which re-syncs); the refresh here also covers no-filesystem
  // modes where the streams are cleared but nothing is written (summary null).
  const endOfDay = useCallback(() => {
    // Land the user in a clean wrap-up state: jump to the Daily notes view, drop
    // out of focus mode (reveal the Sub pane), and force the Timeline pane to
    // a usable height — so the post-EOD greeting / undo and a fresh day's log are
    // right there to act on. Done up front so the transition feels immediate.
    navigate("#/notes"); // jump to the Daily notes view (also closes Settings)
    setSubPaneCollapsed(false); // persists through the hook
    setSubPaneSize(Math.round(window.innerHeight * 0.4));

    store
      .endOfDay()
      .then((summary) => {
        if (summary) {
          notify(
            `Exported the day's log; archived ${summary.archivedCount} item(s).`,
          );
        }
        // Remember the worked time for the post-EOD greeting; `refresh` re-pulls
        // the session (its `canUndoEndOfDay` drives the undo affordance, and
        // survives a re-sync). Archived items are not part of undo, so they stay.
        setLastEodSummary(summary);
        void refreshArchived();
        return refresh();
      })
      .catch((err) => {
        console.error("Todaily: end-of-day failed", err);
        notify("End of day failed.", "error");
      });
  }, [refresh, refreshArchived, notify, setSubPaneSize, setSubPaneCollapsed]);

  // Undo the most recent end-of-day (SPEC#timeline): main restores the day's
  // streams (logs / dailyTasks / notes) from its session-only snapshot and
  // broadcasts store-changed; the refresh here re-syncs them. Archived items are
  // left archived (by design). Resolves to `false` when there is nothing to undo.
  // Confirm first — it's a recovery action whose effect isn't obvious from the
  // rail icon (matches the window.confirm pattern used for deletes).
  const undoEndOfDay = useCallback(async () => {
    if (
      !(await confirm({
        title: "Undo end of day?",
        body: "This restores today's activity log, dailyTasks, and daily notes. Archived items stay archived.",
        confirmLabel: "Undo",
      }))
    )
      return;
    store
      .undoEndOfDay()
      .then((restored) => {
        setLastEodSummary(null);
        if (restored) {
          notify("Restored the day's log.");
          return refresh(); // re-pulls the session (canUndoEndOfDay → false)
        }
        notify("Nothing to undo.");
        return refresh();
      })
      .catch((err) => {
        console.error("Todaily: undo end-of-day failed", err);
        notify("Undo failed.", "error");
      });
  }, [refresh, notify, confirm]);

  // Start a fresh working-day session. If today's daily log
  // already exists, confirm first — a new session would overwrite it at the next
  // EOD. `refresh` re-pulls the session so the greeting updates.
  const startDay = useCallback(async () => {
    if (await store.dailyLogExists()) {
      if (
        !(await confirm({
          title: "A daily log for today already exists.",
          body: "Starting a new day will overwrite it at the next end of day. Continue?",
          confirmLabel: "Start day",
        }))
      )
        return;
    }
    await store.startDay();
    setLastEodSummary(null);
    await refresh();
  }, [refresh, confirm]);

  return {
    restoreItem,
    restoreCold,
    endOfDay,
    undoEndOfDay,
    startDay,
    lastEodSummary,
  };
}
