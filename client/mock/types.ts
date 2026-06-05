// Mock domain types for the Todaily UX prototype.
// These intentionally live under client/mock so they can be thrown away or
// promoted to the real model later. No persistence here — everything is in
// memory so we can feel out the interaction model first.

export type Status = "inbox" | "doing" | "now" | "waiting" | "done";
export type Horizon = "today" | "week" | "someday";
export type Size = "S" | "M" | "L" | null;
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
  starred: boolean;
  size: Size;
  tags: string[];
  parentId: string | null;
  updatedAt: string; // ISO
}

export const STATUS_ORDER: Status[] = [
  "inbox",
  "doing",
  "now",
  "waiting",
  "done",
];
export const HORIZON_ORDER: Horizon[] = ["today", "week", "someday"];

export const STATUS_LABEL: Record<Status, string> = {
  inbox: "Inbox",
  doing: "Doing",
  now: "Now",
  waiting: "Waiting",
  done: "Done",
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  today: "Today",
  week: "Week",
  someday: "Someday",
};
