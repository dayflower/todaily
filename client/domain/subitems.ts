// Text typed into the DetailPage "add subitem" field → flat subitem drafts.
//
// Reuses parseMessage (status brackets, `#tag` extraction, nested checklists),
// then FLATTENS every task line — top-level and nested alike — into a single
// level: the single-level rule (SPEC#sub-todos) forbids grandchildren, and the
// store's `guardParent` is the final authority. Pure and unit-tested; the
// renderer maps the drafts onto `store.create` with `parentId` filled in.

import { parseMessage } from "./parseMessage";
import type { Status } from "./types";

export interface SubitemDraft {
  title: string;
  status: Status;
  tags: string[]; // `#tag` tokens lifted out of the title
  description: string; // Markdown; carried through from nested non-task lines
}

// Two modes, decided by content:
//   - checklist mode — any `- [ ]` / `- [x]` line present: parse, then flatten
//     every task (top-level item + its children) into one level.
//   - bare mode — no task markers: each non-empty line is a plain title with the
//     default `inbox` status (same as Composer's `[ ]`). `#tag` / status tokens
//     only apply in checklist mode, a simple teachable rule.
export function subitemDrafts(text: string): SubitemDraft[] {
  const { items } = parseMessage(text);
  const tasks: SubitemDraft[] = items.flatMap((it) => [
    { title: it.title, status: it.status, tags: it.tags, description: "" },
    ...it.children, // ParsedChild already matches SubitemDraft's shape
  ]);
  if (tasks.length > 0) return tasks;

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((title) => ({ title, status: "inbox", tags: [], description: "" }));
}
