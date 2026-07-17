// Curated milestone emit factories.
//
// System log entries are minted here, at the mutation point, with their human
// `message` pre-rendered. Both MemoryStore and the Electron main `service` call
// `curatedSystemEntries` / `dailyTaskDoneEntry`, so "same behavior in every mode"
// holds. Pure TS — shared across the renderer/main bundles. There is no full-field
// audit log; only the curated milestones the timeline surfaces are produced.
//
// Entries are day-scoped like the rest of `logs[]` (cleared on end-of-day).
// `timeline.ts`'s day filter is a safety net, not the primary scoper.

import { newString } from "../lib/hqid7";
import {
  type DailyTask,
  HORIZON_LABEL,
  type ItemSystemEntry,
  STATUS_LABEL,
  type SystemLogEntry,
  type TodoItem,
} from "./types";

// Project a Timeline `SystemLogEntry` to the lighter `ItemSystemEntry` stored on
// the subject's own `logs[]` (the dual-write twin — SPEC#timeline). Keeps the
// pre-rendered `message` (and `link`, useful for the live session) and drops
// `type` / `subjectTitle` (the Timeline copy stays the machine-readable record).
export function toItemSystemEntry(e: SystemLogEntry): ItemSystemEntry {
  return {
    kind: "system",
    id: e.id,
    createdAt: e.createdAt,
    message: e.message,
    link: e.link,
  };
}

// Mint one system entry — the single spot that stamps `kind`/`id`/`createdAt`.
// Every factory below is a one-line projection onto this shape.
function systemEntry(
  type: SystemLogEntry["type"],
  message: string,
  link: SystemLogEntry["link"],
  subjectTitle: string | null,
  at: string,
): SystemLogEntry {
  return {
    kind: "system",
    id: newString(),
    createdAt: at,
    type,
    message,
    link,
    subjectTitle,
  };
}

// Order-insensitive tag-set equality — a reorder is not a milestone.
function sameTags(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((t) => set.has(t));
}

// The human tail for a tag-change message: the new tags as `#a #b`, or a
// "cleared" phrasing when the new set is empty.
function tagsPhrase(tags: string[]): string {
  return tags.length === 0
    ? "cleared"
    : `to ${tags.map((t) => `#${t}`).join(" ")}`;
}

// The `item.created` milestone for `item`, stamped `at`. Factored out because
// it is minted either at creation (titled up front, e.g. from the Composer) or
// deferred to the empty→titled rename of an inline-edited quick-add.
function createdEntry(item: TodoItem, at: string): SystemLogEntry {
  return systemEntry(
    "item.created",
    `Created task '${item.title}' in ${HORIZON_LABEL[item.horizon]}`,
    { kind: "item", id: item.id },
    item.title,
    at,
  );
}

// Emit the curated milestone system entries a `prev` → `next` item change
// produced, stamped `at`. Only milestones surface — no general field diff. The
// messages name the subject as a "task" (so a TODO milestone is distinct from a
// free-form user note in the timeline) and carry the relevant board context —
// the destination horizon on create, the prior status on done:
//
// - prev null, next present → `item.created`, `Created task '<title>' in <Horizon>`
//   — UNLESS the title is empty (an inline-edited quick-add starts untitled), in
//   which case creation is deferred to the empty→titled rename below.
// - prev present, next null → `item.deleted`, `Deleted task '<title>'` (the item
//   is gone, but the link/id are still recorded) — skipped for an untitled item
//   (its deferred creation never logged, so neither should its cleanup).
// - both present, title empty → non-empty → `item.created` (the deferred create).
// - both present, → done    → `item.done`, `Marked task '<title>' as Done (was
//   <PrevStatus>)`.
// - both present, → dropped → `item.dropped`, `Dropped task '<title>' (was
//   <PrevStatus>)` (the "decided not to do" terminal twin of done).
// - both present, other status move → `item.status`, `Changed task '<title>'
//   status to <Status> (was <PrevStatus>)` (any status change that isn't the
//   into-done / into-dropped cases above — including leaving Done or Dropped).
// - both present, → archived → `item.archived`, `Archived task '<title>'`.
// - both present, archived → active → `item.restored`, `Restored task '<title>'
//   to <Horizon>` (the Archived-view restore; `service.restore` mints it here too).
// - both present, active → active horizon move → `item.horizon`, `Moved task
//   '<title>' to <Horizon>`.
// - both present, child → top level → `item.promoted`, `Promoted task '<title>'
//   to top level` (the DetailPage / row "promote" action clears `parentId`).
// - both present, → nested under a parent (`parentId` set or changed to a
//   non-null) → `item.nested`, `Made task '<title>' a subtask` (the detail
//   page's parent picker). `curatedSystemEntries` only sees prev/next, not the
//   parent record, so the message can't name the parent.
// - both present, `starred` toggled → `item.starred`, `Starred task '<title>'`
//   / `Unstarred task '<title>'` (fires on every change, like tags).
export function curatedSystemEntries(
  prev: TodoItem | null,
  next: TodoItem | null,
  at: string,
): SystemLogEntry[] {
  if (!prev && next) {
    // A quick-added item starts untitled (empty title, inline-edited in place).
    // Defer the `item.created` milestone until the title is first set — see the
    // empty→titled rename case below — so the log never shows `Created task ''`.
    if (next.title.trim() === "") return [];
    return [createdEntry(next, at)];
  }

  if (prev && !next) {
    // An untitled quick-add cleaned up on an empty commit never logged a
    // creation, so it should not log a deletion either.
    if (prev.title.trim() === "") return [];
    return [
      systemEntry(
        "item.deleted",
        `Deleted task '${prev.title}'`,
        { kind: "item", id: prev.id },
        prev.title,
        at,
      ),
    ];
  }

  if (!prev || !next) return [];

  const entries: SystemLogEntry[] = [];
  const emit = (type: SystemLogEntry["type"], message: string) => {
    entries.push(
      systemEntry(type, message, { kind: "item", id: next.id }, next.title, at),
    );
  };

  // A quick-added item's creation is logged the moment its title is first set
  // (empty → non-empty), the real "created" moment for an inline-edited item.
  if (prev.title.trim() === "" && next.title.trim() !== "") {
    entries.push(createdEntry(next, at));
  }

  if (next.status === "done" && prev.status !== "done") {
    emit(
      "item.done",
      `Marked task '${next.title}' as Done (was ${STATUS_LABEL[prev.status]})`,
    );
  } else if (next.status === "dropped" && prev.status !== "dropped") {
    emit(
      "item.dropped",
      `Dropped task '${next.title}' (was ${STATUS_LABEL[prev.status]})`,
    );
  } else if (next.status !== prev.status) {
    emit(
      "item.status",
      `Changed task '${next.title}' status to ${STATUS_LABEL[next.status]} (was ${STATUS_LABEL[prev.status]})`,
    );
  }

  if (next.horizon === "archived" && prev.horizon !== "archived") {
    emit("item.archived", `Archived task '${next.title}'`);
  } else if (prev.horizon === "archived" && next.horizon !== "archived") {
    emit(
      "item.restored",
      `Restored task '${next.title}' to ${HORIZON_LABEL[next.horizon]}`,
    );
  } else if (next.horizon !== prev.horizon && next.horizon !== "archived") {
    emit(
      "item.horizon",
      `Moved task '${next.title}' to ${HORIZON_LABEL[next.horizon]}`,
    );
  }

  // Re-parenting milestones. Detach (child → top level) is the "promote"
  // action; setting or changing a parent (→ non-null) is "nested". The parent's
  // title isn't available here (only prev/next), so the nested message stays
  // generic.
  if (prev.parentId !== null && next.parentId === null) {
    emit("item.promoted", `Promoted task '${next.title}' to top level`);
  } else if (next.parentId !== null && next.parentId !== prev.parentId) {
    emit("item.nested", `Made task '${next.title}' a subtask`);
  }

  // A change to the tag set (add / remove / clear; a pure reorder is not a
  // milestone). Skipped while untitled, like create/delete above.
  if (next.title.trim() !== "" && !sameTags(prev.tags, next.tags)) {
    emit(
      "item.tags",
      `Changed tags of task '${next.title}' ${tagsPhrase(next.tags)}`,
    );
  }

  // A starred toggle (on or off). Like tags, fires on every change (not
  // append-once) and is skipped while untitled.
  if (next.title.trim() !== "" && prev.starred !== next.starred) {
    emit(
      "item.starred",
      `${next.starred ? "Starred" : "Unstarred"} task '${next.title}'`,
    );
  }

  return entries;
}

// The system entry for a standalone Wiki page's creation (SPEC#wiki). Appended
// once, the first time a page is saved (the store guards on the file not yet
// existing). A wiki page is addressed by name, so the link carries the `name`
// (the `[[Name]]` target / `#/wiki/:name` route) in `id`.
export function wikiCreatedEntry(name: string, at: string): SystemLogEntry {
  return systemEntry(
    "wiki.created",
    `Created wiki page '${name}'`,
    { kind: "wiki", id: name },
    name,
    at,
  );
}

// The system entry for a standalone Wiki page's deletion (SPEC#wiki). Appended
// when a page that existed is removed (the store guards on the file existing).
// Unlike `item.deleted`, the link is null: a wiki page is addressed by name, so
// navigating to its name would just open a blank new page (the create-on-edit
// model) — the line stays read-only, with the name kept in `subjectTitle`.
export function wikiDeletedEntry(name: string, at: string): SystemLogEntry {
  return systemEntry(
    "wiki.deleted",
    `Deleted wiki page '${name}'`,
    null,
    name,
    at,
  );
}

// The creation milestone for a daily task, stamped `at`. Dual-written like
// `item.created` (`createdEntry`): once into the day-scoped Timeline and once,
// lighter, onto the task's own `logs[]`. Daily tasks carry no horizon, so the
// message names only the title.
export function dailyTaskCreatedEntry(
  dailyTask: DailyTask,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "daily-task.created",
    `Created daily task '${dailyTask.title}'`,
    { kind: "daily-task", id: dailyTask.id },
    dailyTask.title,
    at,
  );
}

// The deletion milestone for a daily task, stamped `at`. Timeline-only (mirrors
// `item.deleted` in `curatedSystemEntries`): the task is being removed, so there
// is no entity `logs[]` to dual-write onto — the entry is its own record and
// falls back to `subjectTitle`.
export function dailyTaskDeletedEntry(
  dailyTask: DailyTask,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "daily-task.deleted",
    `Deleted daily task '${dailyTask.title}'`,
    { kind: "daily-task", id: dailyTask.id },
    dailyTask.title,
    at,
  );
}

// The system entry for a daily task completion (the row's checkbox). Appended once,
// the first time the dailyTask is checked (the store guards on
// `DailyTask.completedAt`).
export function dailyTaskDoneEntry(
  dailyTask: DailyTask,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "daily-task.done",
    `Completed daily task '${dailyTask.title}'`,
    { kind: "daily-task", id: dailyTask.id },
    dailyTask.title,
    at,
  );
}

// The system entry for a daily task's tag-set change (add / remove / clear). The
// store diffs `prev.tags` vs `next.tags` on `updateDailyTask` and emits one only
// when the set actually changed (a reorder is not a milestone).
export function dailyTaskTagsEntry(
  dailyTask: DailyTask,
  tags: string[],
  at: string,
): SystemLogEntry {
  return systemEntry(
    "daily-task.tags",
    `Changed tags of daily task '${dailyTask.title}' ${tagsPhrase(tags)}`,
    { kind: "daily-task", id: dailyTask.id },
    dailyTask.title,
    at,
  );
}

// The system entry for a daily task's starred toggle (on or off). The store
// diffs `prev.starred` vs `next.starred` on `updateDailyTask` and emits one on
// every change (not append-once), mirroring `item.starred` for items.
export function dailyTaskStarEntry(
  dailyTask: DailyTask,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "daily-task.starred",
    `${dailyTask.starred ? "Starred" : "Unstarred"} daily task '${dailyTask.title}'`,
    { kind: "daily-task", id: dailyTask.id },
    dailyTask.title,
    at,
  );
}

// Emit the curated milestone system entries a `prev` → `next` daily-task change
// produced, stamped `at` — the DailyTask twin of `curatedSystemEntries`. The
// caller (storeCore.updateDailyTask) stamps `completedAt` before calling; the
// append-once guard here reads `prev.completedAt` (never cleared, so unchecking
// and re-checking never re-fires the done entry):
//
// - done false→true, first time → `daily-task.done`
// - tag-set change (a pure reorder is not a milestone) → `daily-task.tags`
// - `starred` toggled (fires on every change) → `daily-task.starred`
export function curatedDailyTaskEntries(
  prev: DailyTask,
  next: DailyTask,
  at: string,
): SystemLogEntry[] {
  const entries: SystemLogEntry[] = [];
  if (next.done && !prev.done && prev.completedAt == null) {
    entries.push(dailyTaskDoneEntry(next, at));
  }
  if (tagsChanged(prev.tags, next.tags)) {
    entries.push(dailyTaskTagsEntry(next, next.tags, at));
  }
  if (prev.starred !== next.starred) {
    entries.push(dailyTaskStarEntry(next, at));
  }
  return entries;
}

// The creation milestone for a Todo item promoted out of a Daily task. Typed
// `item.created` (like any new item — so it lands in the daily log's Created
// section and behaves uniformly downstream), but its message records the
// promotion so the Timeline reads "this came from a daily task" rather than a
// plain create (SPEC#daily-tasks).
export function dailyTaskPromotedEntry(
  item: TodoItem,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "item.created",
    `Promoted daily task '${item.title}' to a Todo in ${HORIZON_LABEL[item.horizon]}`,
    { kind: "item", id: item.id },
    item.title,
    at,
  );
}

// The system entry for a wiki page's tag-set change (add / remove / clear). The
// store diffs the saved page's `tags` against the page on disk and emits one only
// when the set actually changed. A wiki page is addressed by name (see
// `wikiCreatedEntry`), so the link carries the `name` in `id`.
export function wikiTagsEntry(
  name: string,
  tags: string[],
  at: string,
): SystemLogEntry {
  return systemEntry(
    "wiki.tags",
    `Changed tags of wiki page '${name}' ${tagsPhrase(tags)}`,
    { kind: "wiki", id: name },
    name,
    at,
  );
}

// The system entry for a wiki page's starred toggle (on or off). The store diffs
// the saved page's `starred` against the page on disk and emits one on every
// change (not append-once), mirroring `item.starred` / `daily-task.starred`. A
// wiki page is addressed by name (see `wikiCreatedEntry`), so the link carries
// the `name` in `id`.
export function wikiStarEntry(
  name: string,
  starred: boolean,
  at: string,
): SystemLogEntry {
  return systemEntry(
    "wiki.starred",
    `${starred ? "Starred" : "Unstarred"} wiki page '${name}'`,
    { kind: "wiki", id: name },
    name,
    at,
  );
}

// A standalone system entry recording a slash-command run (SPEC#commands). Not
// tied to any entity (like `wikiCreatedEntry`, it is pushed only to the day-scoped
// Timeline `logs[]`, not an entity's own `logs[]`): the caller hands the
// pre-rendered message (success/failure + any stderr). No link / subject.
export function commandRanEntry(message: string, at: string): SystemLogEntry {
  return systemEntry("command.run", message, null, null, at);
}

// Whether two tag sets differ (order-insensitive). Exposed so stores can guard
// their `*.tags` emit the same way `curatedSystemEntries` does for items.
export function tagsChanged(prev: string[], next: string[]): boolean {
  return !sameTags(prev, next);
}
