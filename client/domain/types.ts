// Core domain types for Todaily.
//
// This layer is pure TS — no React, no DOM, no Node — so both the renderer and
// the Electron main process can import it (see PLAN-ELECTRON §8 "shared-bundle
// discipline"). Presentation helpers live in client/lib/visuals.ts, not here.

import type { ItemEvent } from "./events";

export type Status = "inbox" | "ongoing" | "doing" | "waiting" | "done";
// `archived` is a terminal, mutually-exclusive horizon (an archived item has no
// active horizon). It is NOT part of HORIZON_ORDER below — the board tabs,
// kanban columns, and horizon pills only ever offer the three active horizons;
// archived items live in their own read-only view (see SPEC §3.3 / §5.9).
export type Horizon = "today" | "week" | "someday" | "archived";
// The horizons that appear on the boards (tabs, columns, pickers). `archived`
// is excluded — archived items live only in the read-only Archived view.
export type ActiveHorizon = Exclude<Horizon, "archived">;
export type Size = "XS" | "S" | "M" | "L" | "XL" | "XXL" | null;
export type View = "list" | "kanban" | "horizon";

export interface Comment {
  id: string;
  body: string; // Markdown
  createdAt: string; // ISO
}

export interface Item {
  id: string;
  title: string;
  detail: string; // Markdown (Lexical-edited)
  wiki: string; // Markdown (Lexical-edited)
  comments: Comment[];
  status: Status;
  horizon: Horizon;
  archivedAt: string | null; // ISO, set when horizon === "archived"
  // ISO, stamped when status transitions *into* `waiting`, cleared when it leaves
  // (mirrors `archivedAt`). Drives the "Nd waiting" age label — counting from when
  // the item entered waiting, not from the last edit (which `updatedAt` tracks).
  waitingSince: string | null;
  starred: boolean;
  size: Size;
  tags: string[];
  parentId: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// A standalone Wiki page (SPEC §6.7). Named long-form notes, addressed by
// `name` (the `[[Name]]` wikilink target) and backed by a single **plain
// Markdown** file in the vault (`wiki/<slug(name)>.md`) — no Todaily frontmatter,
// so the file interoperates cleanly with Obsidian (the filename is the identity,
// like an Obsidian note). Distinct from an item's `wiki` field: these are global,
// not attached to any task. Not day-scoped, never archived. `name` is supplied by
// the caller (the route / wikilink), not stored in the file.
export interface WikiPage {
  name: string; // the page name (wikilink target); == the file's slug on disk
  body: string; // the file's Markdown content (Lexical-edited)
}

// A new item before the store assigns the server-owned fields. The store mints
// `id` (via hqid7's newString) and stamps `createdAt`/`updatedAt` (SPEC §4.1).
export type NewItem = Omit<Item, "id" | "createdAt" | "updatedAt">;

// A meeting in the day-scoped right-pane list. Each line of the registration
// popover (markers like `- ` / `- [ ] ` stripped) becomes one Meeting; the title
// links to its minutes page (long-form `wiki` Markdown + threaded `comments`,
// mirroring an item's note surface). Day-scoped — the end-of-day pipeline mirrors
// each meeting to a `meeting/YYYYMM/<created> <title>.md` vault file and then
// clears the day's list (like `logs` / `events`). `comments` reuses the item
// Comment shape; the store mints `id` and stamps `createdAt` / `updatedAt`.
export interface Meeting {
  id: string;
  title: string;
  // Manual completion flag toggled by the row's leading checkbox — a human marks
  // a meeting done (deliberately not derived from the clock).
  done: boolean;
  // ISO, stamped when `done` transitions false→true, cleared when it goes back
  // (mirrors `archivedAt` / `waitingSince`). Drives the "Completed meeting" system
  // message in the activity-log timeline — recording *when* it was checked.
  completedAt: string | null;
  wiki: string; // Markdown minutes body (Lexical-edited)
  comments: Comment[];
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// A new meeting before the store assigns the owned fields (mirrors `NewItem`).
export type NewMeeting = Omit<Meeting, "id" | "createdAt" | "updatedAt">;

// A user-authored note in the activity-log timeline (SPEC §3.7). Distinct from
// `ItemEvent` (system, immutable) and per-item `Comment` (scoped to one item):
// a free, global, editable note. Day-scoped — the end-of-day export removes the
// day's entries from the blob (SPEC §5.10).
export interface LogEntry {
  id: string; // hqid7 newString()
  body: string; // Markdown (Lexical-edited)
  createdAt: string; // ISO 8601
  editedAt: string | null; // set when edited; null if never edited
  // Reserved for a later logical-delete switch (SPEC §8). The first cut deletes
  // physically (drop from logs[]), so this stays null in practice for now.
  deletedAt: string | null;
}

// A merged, time-ordered timeline entry (SPEC §5.10). A tagged union so the UI
// renders user notes (`log`) differently from curated system messages (`event`).
// `at` is hoisted onto both arms so sorting / day-scoping never reaches inside.
export type TimelineEntry =
  | { kind: "log"; at: string; entry: LogEntry }
  | {
      kind: "event";
      at: string;
      event: ItemEvent;
      itemId: string;
      // Pre-rendered human-readable system-message line (e.g. "Marked 'Buy
      // milk' as Done"); built in the domain layer so the UI stays dumb and the
      // wording is unit-tested.
      text: string;
    }
  // A meeting completion (the row's checkbox), derived from `Meeting.completedAt`
  // (no separate event stream — the day-scoped meetings already carry the time).
  // Renders like an `event` line but links to the meeting's minutes page.
  | {
      kind: "meeting-event";
      at: string;
      meetingId: string;
      text: string;
    };

export const STATUS_ORDER: Status[] = [
  "inbox",
  "ongoing",
  "doing",
  "waiting",
  "done",
];
// Active horizons only — drives the board tabs, kanban/horizon columns, and the
// horizon pickers. `archived` is intentionally excluded (see Horizon above).
export const HORIZON_ORDER: ActiveHorizon[] = ["today", "week", "someday"];

export const STATUS_LABEL: Record<Status, string> = {
  inbox: "Inbox",
  ongoing: "Ongoing",
  doing: "Doing",
  waiting: "Waiting",
  done: "Done",
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  today: "Today",
  week: "Week",
  someday: "Someday",
  archived: "Archived",
};
