// The cross-cutting orchestration of the store (Phase 4 #6): the end-of-day
// pipeline and archive-restore. Both span concerns — they read/write the file
// tree AND mutate the shared in-memory working set — so they sit above
// ItemService (whose session/undo/clear helpers they reuse) and FileTreeService.
//
// `vault` is nullable: a no-vault EOD (memory/test fallback) still snapshots and
// clears the day, it just skips the file mirroring and returns null.

import { dailyTaskHasContent } from "../../client/domain/dailyTaskMarkdown";
import {
  curatedSystemEntries,
  toItemSystemEntry,
} from "../../client/domain/events";
import { TERMINAL_STATUSES, type TodoItem } from "../../client/domain/types";
import { clone, localDayKey, now } from "../../client/domain/util";
import type { ArchivedRef, ExportSummary } from "../../client/store/types";
import { exportDailyLog } from "../export/dailyLog";
import {
  appendArchived,
  readArchivedIndex,
  removeArchived,
} from "./archivedIndex";
import type { Blobs } from "./blobs";
import { readItemFileByRef, writeItemFile } from "./itemFiles";
import type { ItemService } from "./itemService";
import type { Persist, StoreState } from "./storeState";
import type { Vault } from "./vault";

// The minimal index row for an archived item. The item's key is already the
// vault-relative path stored as the link. Falls back to `updatedAt` when an
// archived item has no `archivedAt` stamped.
function toArchivedRef(vault: Vault, item: TodoItem): ArchivedRef {
  return {
    id: item.id,
    title: item.title,
    archivedAt: item.archivedAt ?? item.updatedAt,
    path: vault.itemPath(item),
  };
}

// Feel-good "what you got done today" stats for the post-EOD greeting. Pure —
// computed from the pre-EOD state before archiving drops done items and the
// day's streams are cleared.
export interface EodStats {
  doneTaskCount: number;
  doneDailyTaskCount: number;
  createdWikiTitles: string[];
  longestDone: { title: string; days: number } | null;
}

// `completedAt` (latest completion) keys the done-today set, so a reopened-
// and-recompleted task counts once at its real time, never double.
export function computeEodStats(
  state: Pick<StoreState, "items" | "dailyTasks" | "logs">,
  todayKey: string,
): EodStats {
  const doneTodayTasks = state.items.filter(
    (it) =>
      it.completedAt != null &&
      localDayKey(new Date(it.completedAt)) === todayKey,
  );
  const doneTaskCount = doneTodayTasks.length;
  const doneDailyTaskCount = state.dailyTasks.filter(
    (m) =>
      m.completedAt != null &&
      localDayKey(new Date(m.completedAt)) === todayKey,
  ).length;
  // Titles of wiki pages created today — the whole `logs[]` is day-scoped, so
  // every `wiki.created` entry is today's. Dedupe and drop any title-less ones.
  const createdWikiTitles = Array.from(
    new Set(
      state.logs.flatMap((e) =>
        e.kind === "system" && e.type === "wiki.created"
          ? [e.subjectTitle ?? e.link?.id ?? ""]
          : [],
      ),
    ),
  ).filter((t) => t.length > 0);
  // The task completed today that sat open the longest (max completedAt −
  // createdAt), in whole days — "you finally closed out that old one".
  const longestDone = doneTodayTasks
    .map((it) => ({
      title: it.title,
      days: Math.floor(
        (new Date(it.completedAt as string).getTime() -
          new Date(it.createdAt).getTime()) /
          86_400_000,
      ),
    }))
    .reduce<{ title: string; days: number } | null>(
      (best, cur) => (best && best.days >= cur.days ? best : cur),
      null,
    );
  return { doneTaskCount, doneDailyTaskCount, createdWikiTitles, longestDone };
}

// Pick the items EOD archives: top-level terminal items (done OR dropped),
// cascading to their children. A terminal CHILD is never archived on its own —
// its record stays visible under the parent (SPEC#status-and-horizon) — but when
// a top-level parent is terminal it is archived together with all its children,
// retiring the record with its context once the whole tree leaves the active
// flow. Pure — already-archived items are excluded.
export function selectArchiveTargets(items: TodoItem[]): TodoItem[] {
  const terminal = new Set<string>(TERMINAL_STATUSES);
  const terminalParentIds = new Set(
    items
      .filter(
        (it) =>
          it.parentId === null &&
          terminal.has(it.status) &&
          it.horizon !== "archived",
      )
      .map((it) => it.id),
  );
  return items.filter(
    (it) =>
      it.horizon !== "archived" &&
      (terminalParentIds.has(it.id) ||
        (it.parentId !== null && terminalParentIds.has(it.parentId))),
  );
}

export class PipelineService {
  constructor(
    private readonly state: StoreState,
    private readonly persist: Persist,
    // The vault + its backend travel together: both present (a configured vault)
    // or both null (the memory/test fallback, which skips file mirroring).
    private readonly blobs: Blobs | null,
    private readonly vault: Vault | null,
    private readonly items: ItemService,
  ) {}

  // Single end-of-day pipeline, collapsing the old
  // split of `endOfDay` (export + clear) and `archiveDone` (archive) into one
  // atomic-ish sequence:
  //
  //   1. Mirror to per-item files every item changed today (updatedAt local-day
  //      is today, OR referenced by a today system log entry), plus every done
  //      item about to be archived (force-written so its file isn't stale).
  //   2. Write daily/<date>/YYYYMMDD.md from the day's timeline, with the day's
  //      daily tasks inlined as a section (no per-task files, SPEC#daily-tasks).
  //   3. Archive done items: write the final archived file + an archived.md row,
  //      then drop them from `items` (archive is index-only — no horizon mutation
  //      entry; `archivedAt` is stamped on the written file/row, SPEC#status-and-horizon).
  //   4. Clear the day's `logs` AND `dailyTasks`; persist.
  //
  // Ordering matters for crash-safety (cross-cutting "Partial-failure"): all
  // files + the index are written BEFORE `items` is trimmed and the day's streams
  // are cleared, so a crash mid-EOD leaves data recoverable from JSON (re-run EOD).
  // Returns `null` when there is no vault (memory/test fallback) — the day's
  // streams are still cleared.
  async endOfDay(): Promise<ExportSummary | null> {
    // Snapshot the day's streams before anything clears them, so `undoEndOfDay`
    // can restore them (session-only). Skip the snapshot for an empty day —
    // there is nothing to put back.
    this.items.captureUndoSnapshot();
    // The working day is the session's start day, not "now" —
    // so an EOD pressed past midnight still targets the day the work happened on.
    // Falls back to now for a session-less (Start-day-skipped, zero-activity) EOD.
    const startedAt = this.state.sessionStartedAt;
    const day = startedAt ? new Date(startedAt) : new Date();
    this.state.lastSessionDay = localDayKey(day);
    const workedMinutes = startedAt
      ? Math.round((Date.now() - new Date(startedAt).getTime()) / 60000)
      : null;
    if (!this.vault || !this.blobs) {
      this.items.clearDay();
      return null;
    }
    const vault = this.vault;
    const blobs = this.blobs;
    const todayKey = localDayKey(day);

    // Feel-good "what you got done today" stats for the post-EOD greeting,
    // computed before step 3 archives done items and step 4 clears the streams.
    const stats = computeEodStats(this.state, todayKey);

    // The items EOD archives (terminal top-level parents + their children).
    const toArchive = selectArchiveTargets(this.state.items);
    const archiveIds = new Set(toArchive.map((it) => it.id));
    // Items referenced by a today system log entry (created/done/archived/…) —
    // their `link.id` flags "touched today" for the mirror step.
    const touchedToday = new Set(
      this.state.logs.flatMap((e) =>
        e.kind === "system" && e.link?.kind === "item" ? [e.link.id] : [],
      ),
    );

    // Step 1 — mirror items changed today that are NOT about to be archived
    // (the archived ones get their final file in step 3).
    let itemFileCount = 0;
    for (const it of this.state.items) {
      if (archiveIds.has(it.id)) continue;
      // Session-based "changed" test: an item edited since the
      // session started, OR referenced by a system log entry this session. ISO
      // strings sort lexicographically = chronologically. This is stricter than
      // the old calendar-day test — a title/notes edit emits no curated entry, so
      // it is absent from `touchedToday`, but `updatedAt >= startedAt` still
      // catches it. Falls back to the calendar day for a session-less EOD.
      const changedThisSession =
        startedAt != null
          ? it.updatedAt >= startedAt || touchedToday.has(it.id)
          : localDayKey(new Date(it.updatedAt)) === todayKey ||
            touchedToday.has(it.id);
      if (changedThisSession) {
        await writeItemFile(blobs, vault, it);
        itemFileCount += 1;
      }
    }

    // Step 2 — daily activity log (the day's daily tasks are inlined into it).
    const itemCount = await exportDailyLog({
      blobs,
      logs: this.state.logs,
      items: this.state.items,
      dailyTasks: this.state.dailyTasks,
      notes: this.state.notes,
      dailyKey: vault.dailyPath(day),
      linkTarget: (it) => vault.itemLinkTarget(it),
      day,
    });

    // Step 3 — archive terminal items (file + index row, then drop from JSON).
    const at = now();
    for (const it of toArchive) {
      const archived: TodoItem = {
        ...it,
        horizon: "archived",
        archivedAt: it.archivedAt ?? at,
      };
      await writeItemFile(blobs, vault, archived);
      await appendArchived(blobs, vault, toArchivedRef(vault, archived));
      itemFileCount += 1;
    }
    this.state.items = this.state.items.filter((it) => !archiveIds.has(it.id));

    // The day's daily tasks were inlined into the daily log in step 2 (no
    // per-task files). `dailyTaskCount` reports how many carried notes/comments
    // worth a `###` subsection there (a bare title + done is only a checklist
    // line), for the export summary.
    const dailyTaskCount =
      this.state.dailyTasks.filter(dailyTaskHasContent).length;

    // Step 4 — clear the day's streams and persist.
    this.items.clearDay();

    return {
      dir: blobs.label,
      itemCount,
      fileCount: 1,
      archivedCount: toArchive.length,
      itemFileCount,
      dailyTaskCount,
      workedMinutes,
      ...stats,
    };
  }

  // Restore an archived item to the active board: read it back, drop its index
  // row, refresh its file, and push it into `items`. The pre-archive horizon is
  // not preserved (archive is index-only now), so it lands on `someday` — a
  // neutral active horizon to re-triage (Phase 6.2) — with `archivedAt` cleared.
  async restore(id: string): Promise<TodoItem> {
    if (!this.vault || !this.blobs)
      throw new Error("TodoService.restore: no vault");
    const blobs = this.blobs;
    const ref = (await readArchivedIndex(blobs, this.vault)).find(
      (r) => r.id === id,
    );
    if (!ref)
      throw new Error(`TodoService.restore: unknown archived item ${id}`);
    // Falls back to the frontmatter-id scan when `ref.path` went stale — e.g.
    // the date-folder layout changed since archiving (SPEC#persistence).
    const item = await readItemFileByRef(blobs, this.vault, ref);
    if (!item) throw new Error(`TodoService.restore: file missing for ${id}`);
    const at = now();
    // Restore pushes an `item.restored` entry into the day-scoped `logs[]`, so it
    // must belong to a started session.
    this.items.ensureSession(at);
    const restored: TodoItem = {
      ...item,
      horizon: "someday",
      archivedAt: null,
      updatedAt: at,
    };
    // Surface the restore as a curated milestone (the file read above carries the
    // pre-restore `horizon: "archived"`, so this emits `item.restored`). Dual-write
    // it: the lighter twin into the item's durable `logs[]` (embedded before the
    // file is written) and the full entry into the day-scoped Timeline.
    const sys = curatedSystemEntries(item, restored, at);
    restored.logs.push(...sys.map(toItemSystemEntry));
    await removeArchived(blobs, this.vault, id);
    await writeItemFile(blobs, this.vault, restored); // keep the mirror current
    this.state.items.push(restored);
    this.state.logs.push(...sys);
    this.persist();
    return clone(restored);
  }
}
