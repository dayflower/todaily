// Curated milestone emit factories (PLAN-UNIFIED-LOG §4.2).
//
// System log entries are minted here, at the mutation point, with their human
// `message` pre-rendered. Both MemoryStore and the Electron main `service` call
// `curatedSystemEntries` / `meetingDoneEntry`, so "same behavior in every mode"
// holds. Pure TS — shared across the renderer/main bundles. There is no full-field
// audit log; only the curated milestones the timeline surfaces are produced.
//
// Entries are day-scoped like the rest of `logs[]` (cleared on end-of-day,
// PLAN-UNIFIED-LOG §5). `timeline.ts`'s day filter is a safety net, not the
// primary scoper.

import { newString } from "../lib/hqid7";
import {
  HORIZON_LABEL,
  type Item,
  type Meeting,
  STATUS_LABEL,
  type SystemLogEntry,
} from "./types";

// Emit the curated milestone system entries a `prev` → `next` item change
// produced, stamped `at`. Only milestones surface — no general field diff. The
// messages name the subject as a "task" (so a TODO milestone is distinct from a
// free-form user note in the timeline) and carry the relevant board context —
// the destination horizon on create, the prior status on done:
//
// - prev null, next present → `item.created`, `Created task '<title>' in <Horizon>`.
// - prev present, next null → `item.deleted`, `Deleted task '<title>'` (the item
//   is gone, but the link/id are still recorded).
// - both present, → done    → `item.done`, `Marked task '<title>' as Done (was
//   <PrevStatus>)`.
// - both present, other status move → `item.status`, `Changed task '<title>'
//   status to <Status> (was <PrevStatus>)` (any status change that isn't the
//   into-done case above — including leaving Done).
// - both present, → archived → `item.archived`, `Archived task '<title>'`.
// - both present, archived → active → `item.restored`, `Restored task '<title>'
//   to <Horizon>` (the Archived-view restore; `service.restore` mints it here too).
// - both present, active → active horizon move → `item.horizon`, `Moved task
//   '<title>' to <Horizon>`.
// - both present, child → top level → `item.promoted`, `Promoted task '<title>'
//   to top level` (the DetailPage / row "promote" action clears `parentId`; only
//   the detach direction is logged — re-parenting is out of scope).
export function curatedSystemEntries(
  prev: Item | null,
  next: Item | null,
  at: string,
): SystemLogEntry[] {
  if (!prev && next) {
    return [
      {
        kind: "system",
        id: newString(),
        createdAt: at,
        type: "item.created",
        message: `Created task '${next.title}' in ${HORIZON_LABEL[next.horizon]}`,
        link: { kind: "item", id: next.id },
        subjectTitle: next.title,
      },
    ];
  }

  if (prev && !next) {
    return [
      {
        kind: "system",
        id: newString(),
        createdAt: at,
        type: "item.deleted",
        message: `Deleted task '${prev.title}'`,
        link: { kind: "item", id: prev.id },
        subjectTitle: prev.title,
      },
    ];
  }

  if (!prev || !next) return [];

  const entries: SystemLogEntry[] = [];

  if (next.status === "done" && prev.status !== "done") {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.done",
      message: `Marked task '${next.title}' as Done (was ${STATUS_LABEL[prev.status]})`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  } else if (next.status !== prev.status) {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.status",
      message: `Changed task '${next.title}' status to ${STATUS_LABEL[next.status]} (was ${STATUS_LABEL[prev.status]})`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  }

  if (next.horizon === "archived" && prev.horizon !== "archived") {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.archived",
      message: `Archived task '${next.title}'`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  } else if (prev.horizon === "archived" && next.horizon !== "archived") {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.restored",
      message: `Restored task '${next.title}' to ${HORIZON_LABEL[next.horizon]}`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  } else if (next.horizon !== prev.horizon && next.horizon !== "archived") {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.horizon",
      message: `Moved task '${next.title}' to ${HORIZON_LABEL[next.horizon]}`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  }

  // Detach a subtask into a top-level item (the "promote" action). Only the
  // child → top-level direction is a milestone; re-parenting is not built.
  if (prev.parentId !== null && next.parentId === null) {
    entries.push({
      kind: "system",
      id: newString(),
      createdAt: at,
      type: "item.promoted",
      message: `Promoted task '${next.title}' to top level`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  }

  return entries;
}

// The system entry for a standalone Wiki page's creation (SPEC §6.7). Appended
// once, the first time a page is saved (the store guards on the file not yet
// existing). A wiki page is addressed by name, so the link carries the `name`
// (the `[[Name]]` target / `#/wiki/:name` route) in `id`.
export function wikiCreatedEntry(name: string, at: string): SystemLogEntry {
  return {
    kind: "system",
    id: newString(),
    createdAt: at,
    type: "wiki.created",
    message: `Created wiki page '${name}'`,
    link: { kind: "wiki", id: name },
    subjectTitle: name,
  };
}

// The system entry for a standalone Wiki page's deletion (SPEC §6.7). Appended
// when a page that existed is removed (the store guards on the file existing).
// Unlike `item.deleted`, the link is null: a wiki page is addressed by name, so
// navigating to its name would just open a blank new page (the create-on-edit
// model) — the line stays read-only, with the name kept in `subjectTitle`.
export function wikiDeletedEntry(name: string, at: string): SystemLogEntry {
  return {
    kind: "system",
    id: newString(),
    createdAt: at,
    type: "wiki.deleted",
    message: `Deleted wiki page '${name}'`,
    link: null,
    subjectTitle: name,
  };
}

// The system entry for a meeting completion (the row's checkbox). Appended once,
// the first time the meeting is checked (see PLAN-UNIFIED-LOG §5.2 — the store
// guards on `Meeting.completedAt`).
export function meetingDoneEntry(meeting: Meeting, at: string): SystemLogEntry {
  return {
    kind: "system",
    id: newString(),
    createdAt: at,
    type: "meeting.done",
    message: `Completed meeting '${meeting.title}'`,
    link: { kind: "meeting", id: meeting.id },
    subjectTitle: meeting.title,
  };
}
