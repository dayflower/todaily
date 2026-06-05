// Mock domain types for the Todaily UX prototype.
// These intentionally live under client/mock so they can be thrown away or
// promoted to the real model later. No persistence here — everything is in
// memory so we can feel out the interaction model first.

export type Status = "inbox" | "active" | "focus" | "waiting" | "done";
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
  starred: boolean;
  size: Size;
  tags: string[];
  parentId: string | null;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export const STATUS_ORDER: Status[] = [
  "inbox",
  "active",
  "focus",
  "waiting",
  "done",
];
// Active horizons only — drives the board tabs, kanban/horizon columns, and the
// horizon pickers. `archived` is intentionally excluded (see Horizon above).
export const HORIZON_ORDER: ActiveHorizon[] = ["today", "week", "someday"];

export const STATUS_LABEL: Record<Status, string> = {
  inbox: "Inbox",
  active: "Active",
  focus: "Focus",
  waiting: "Waiting",
  done: "Done",
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  today: "Today",
  week: "Week",
  someday: "Someday",
  archived: "Archived",
};
