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
import type { Item, Meeting, SystemLogEntry } from "./types";

// Emit the curated milestone system entries a `prev` → `next` item change
// produced, stamped `at`. Only milestones surface — no general field diff:
//
// - prev null, next present → `item.created`, `Created '<title>'`.
// - prev present, next null → `item.deleted`, `Deleted '<title>'` (the item is
//   gone, but the link/id are still recorded).
// - both present, → done    → `item.done`, `Marked '<title>' as Done`.
// - both present, → archived → `item.archived`, `Archived '<title>'`.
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
        message: `Created '${next.title}'`,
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
        message: `Deleted '${prev.title}'`,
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
      message: `Marked '${next.title}' as Done`,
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
      message: `Archived '${next.title}'`,
      link: { kind: "item", id: next.id },
      subjectTitle: next.title,
    });
  }

  return entries;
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
