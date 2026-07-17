// Send-time note-vs-task split for the activity-log composer (SPEC#timeline).
//
// Operates on **serialized Markdown**, never raw keystrokes: the Lexical editor
// turns `- [ ]` into a checklist node and emits Markdown, so we parse that. Pure
// and heavily unit-tested; free of id-minting and timestamps (the renderer maps
// the returned drafts onto `store.create` / `store.appendLog`). Never throws —
// pathological input falls back to a plain note.

import type { Status } from "./types";

// Bracket token → status (case-insensitive, exact tokens only — SPEC#timeline).
// Empty / whitespace (`[ ]`, `[]`) is `inbox`. Anything not listed here (e.g.
// `[foo]`, `[wait]`) is NOT a task — the line stays prose.
//
// `ongoing` / `doing` are the canonical tokens; the old `active` / `focus`
// spellings remain accepted as aliases for the same statuses.
const STATUS_BY_BRACKET: Record<string, Status> = {
  "": "inbox",
  inbox: "inbox",
  ongoing: "ongoing",
  active: "ongoing",
  doing: "doing",
  focus: "doing",
  waiting: "waiting",
  x: "done",
  done: "done",
  dropped: "dropped",
};

export interface ParsedChild {
  title: string;
  status: Status;
  tags: string[]; // `#tag` tokens lifted out of the title
  description: string; // Markdown; deeper-than-one-level lines flattened here (SPEC#sub-todos)
}

export interface ParsedItem {
  title: string;
  status: Status;
  tags: string[]; // `#tag` tokens lifted out of the title
  children: ParsedChild[]; // nested checkbox lines → sub-items
  notes: string; // nested non-checkbox lines appended here
}

export interface ParsedDraft {
  // One entry per top-level checkbox line. `horizon` is fixed to `today` by the
  // caller (not here).
  items: ParsedItem[];
  // Top-level prose → one LogEntry; null if there is none.
  note: string | null;
}

// Indentation width of a leading-whitespace run, tabs counted as 4. Used only
// for *relative* nesting comparisons within one top-level item's subtree.
function indentWidth(ws: string): number {
  let w = 0;
  for (const ch of ws) w += ch === "\t" ? 4 : 1;
  return w;
}

// Map a bracket's inner token to a status, or null when it isn't a task token.
// `Object.hasOwn` guard so inherited keys (`toString`, …) never match.
function bracketStatus(inner: string): Status | null {
  const key = inner.trim().toLowerCase();
  return Object.hasOwn(STATUS_BY_BRACKET, key) ? STATUS_BY_BRACKET[key] : null;
}

// The one `#tag` token shape (preceded by start-of-string or whitespace) —
// Unicode-aware so non-ASCII tags work; `C#`-style suffixes don't match (the
// `#` must follow whitespace/start). Every hashtag consumer below builds its
// regex from this single source, so what counts as a tag is decided in exactly
// one place. `tagRe()` mints a fresh instance per call: the `/g` flag makes
// `lastIndex` stateful, so a shared instance would skip matches across calls.
const TAG_RE_SRC = /(?:^|\s)#([\p{L}\p{N}_-]+)/gu.source;
const tagRe = () => new RegExp(TAG_RE_SRC, "gu");

// Lift `#tag` tokens out of a task title; the remaining words become the title.
// Shared by the send-time parse and `renameWithTags` (inline title rename), so a
// hashtag is lifted out the same way wherever a task title is authored.
function extractTags(text: string): { title: string; tags: string[] } {
  const tags: string[] = [];
  const title = text
    .replace(tagRe(), (_m, tag: string) => {
      tags.push(tag);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { title, tags: [...new Set(tags)] };
}

// Apply an inline title rename, lifting any inline `#tag` tokens out of the new
// title into the tag set, the same way the composer's send-time parse does
// (`extractTags`). With no hashtag the title is returned verbatim (no whitespace
// rewrite) and the tags are untouched; otherwise the lifted tags merge into the
// existing ones as a deduped union, and a title that was *only* hashtags keeps
// its raw text so the item never loses its title. Pure (no React) so the hook's
// `renameItem` mutator can delegate here and it stays unit-testable.
export function renameWithTags(
  rawTitle: string,
  existingTags: string[],
): { title: string; tags: string[] } {
  const { title, tags } = extractTags(rawTitle);
  if (tags.length === 0) return { title: rawTitle, tags: existingTags };
  const merged = [...existingTags];
  for (const t of tags) if (!merged.includes(t)) merged.push(t);
  return { title: title || rawTitle, tags: merged };
}

// Does `text` contain the hashtag `#tag` (case-insensitive)? Reuses the same
// tag shape as the composer (TAG_RE_SRC above) so `C#` stays excluded in exactly
// one place. Exported for the activity-log timeline filter
// (`filterTimelineByTag`), which scopes to the current day's user notes.
export function bodyHasTag(text: string, tag: string): boolean {
  const want = tag.toLowerCase();
  for (const m of text.matchAll(tagRe())) {
    if (m[1].toLowerCase() === want) return true;
  }
  return false;
}

// Every `#tag` token in `text` (without `#`), in order, dups included — the same
// shape `bodyHasTag` matches, so the Tags index agrees with tag search on what a
// note's tags are. Exported for the cross-cutting tag aggregation (`listTags`).
export function bodyTags(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(tagRe())) out.push(m[1]);
  return out;
}

// A list marker with at least one space before its content ("- foo"). The
// no-space form is only honored when a checkbox follows immediately (LIST_TIGHT_RE
// below), so plain prose like "-5 degrees" stays prose.
const LIST_RE = /^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/;
// A list marker glued straight onto a checkbox ("-[waiting] foo", no space).
const LIST_TIGHT_RE = /^(\s*)(?:[-*+]|\d+\.)(\[[^\]]*\].*)$/;
const CHECKBOX_RE = /^\[([^\]]*)\]\s*(.*)$/;
const LEADING_WS_RE = /^(\s*)(.*)$/;

type Token =
  | { kind: "blank" }
  | {
      kind: "task";
      indent: number;
      title: string;
      status: Status;
      tags: string[];
    }
  | { kind: "text"; indent: number; text: string };

// Try to read `content` as a checkbox task at `indent`; null if it isn't one.
function asTask(indent: number, content: string): Token | null {
  const box = CHECKBOX_RE.exec(content);
  if (!box) return null;
  const status = bracketStatus(box[1]);
  if (status === null) return null;
  const { title, tags } = extractTags(box[2]);
  return { kind: "task", indent, title, status, tags };
}

function classify(line: string, bareBracketTasks: boolean): Token {
  if (line.trim() === "") return { kind: "blank" };

  const list = LIST_RE.exec(line);
  if (list) {
    const indent = indentWidth(list[1]);
    const content = list[2];
    const task = asTask(indent, content);
    if (task) return task;
    // A non-task list item ("- foo", "- [bar] baz") is treated as plain text.
    return { kind: "text", indent, text: content.trim() };
  }

  // No-space checkbox ("-[waiting] foo"): a task only when the bracket is a
  // valid status token; otherwise fall through so the raw line stays prose.
  const tight = LIST_TIGHT_RE.exec(line);
  if (tight) {
    const task = asTask(indentWidth(tight[1]), tight[2]);
    if (task) return task;
  }

  const m = LEADING_WS_RE.exec(line) as RegExpExecArray;
  // Capture mode (`bareBracketTasks`): a bare "[doing] foo" line — a status
  // bracket with no list marker — is a task too, so the user can set a status
  // without typing "- [ ]". A non-status bracket ("[foo] bar") stays prose.
  if (bareBracketTasks) {
    const task = asTask(indentWidth(m[1]), m[2]);
    if (task) return task;
  }
  return { kind: "text", indent: indentWidth(m[1]), text: m[2].trim() };
}

interface ChildBuilder {
  title: string;
  status: Status;
  tags: string[];
  description: string[];
}

interface ItemBuilder {
  title: string;
  status: Status;
  tags: string[];
  children: ChildBuilder[];
  notes: string[];
}

export interface ParseOptions {
  // Recognize a bare "[status] text" line (no `- ` list marker) as a task. Used
  // by the composer's TODO-capture mode so a status can be set without typing a
  // checkbox. Off by default — the normal note-vs-task split is unchanged.
  bareBracketTasks?: boolean;
}

export function parseMessage(
  markdown: string,
  options?: ParseOptions,
): ParsedDraft {
  const bareBracketTasks = options?.bareBracketTasks ?? false;
  const items: ItemBuilder[] = [];
  const noteLines: string[] = [];

  let currentItem: ItemBuilder | null = null;
  let currentChild: ChildBuilder | null = null;
  // The indent of the first nested line under the current item — its "level 1".
  // Lines indented deeper than this are flattened into the current child (SPEC#sub-todos).
  let level1Indent: number | null = null;

  for (const line of markdown.split("\n")) {
    const tok = classify(line, bareBracketTasks);
    if (tok.kind === "blank") continue;

    // Top-level checkbox → a new top-level item.
    if (tok.kind === "task" && tok.indent === 0) {
      currentItem = {
        title: tok.title,
        status: tok.status,
        tags: tok.tags,
        children: [],
        notes: [],
      };
      items.push(currentItem);
      currentChild = null;
      level1Indent = null;
      continue;
    }

    const text = tok.kind === "task" ? tok.title : tok.text;

    // Top-level prose, or any line with no item to attach to → note.
    if (!currentItem || tok.indent === 0) {
      noteLines.push(text);
      continue;
    }

    // Indented content under the current item.
    if (level1Indent === null) level1Indent = tok.indent;

    if (tok.kind === "task" && tok.indent <= level1Indent) {
      // Level-1 nested checkbox → a sub-item.
      currentChild = {
        title: tok.title,
        status: tok.status,
        tags: tok.tags,
        description: [],
      };
      currentItem.children.push(currentChild);
      continue;
    }

    // A deeper task, or any non-checkbox nested line. Deeper-than-level-1 lines
    // flatten into the current sub-item's description (SPEC#sub-todos); level-1 non-checkbox
    // prose goes to the item's notes.
    if (currentChild && tok.indent > level1Indent) {
      currentChild.description.push(text);
    } else {
      currentItem.notes.push(text);
    }
  }

  const built: ParsedItem[] = items.map((it) => ({
    title: it.title,
    status: it.status,
    tags: it.tags,
    notes: it.notes.join("\n"),
    children: it.children.map((c) => ({
      title: c.title,
      status: c.status,
      tags: c.tags,
      description: c.description.join("\n"),
    })),
  }));

  // No checkbox anywhere → the whole message is one note. Otherwise the
  // top-level prose (if any) becomes one note alongside the items.
  let note: string | null;
  if (built.length === 0) {
    const whole = markdown.trim();
    note = whole === "" ? null : whole;
  } else {
    const prose = noteLines.join("\n").trim();
    note = prose === "" ? null : prose;
  }

  return { items: built, note };
}
