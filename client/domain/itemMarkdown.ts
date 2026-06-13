// TaskItem ↔ Markdown (PLAN-FILE-STORAGE Phase 2).
//
// A pure-TS serializer/parser for the per-item Markdown files that back the
// file-tree store (todo/YYYY/MM/<created> <title>.md). No Node / DOM imports, so
// it is unit-tested in isolation and shared across bundles, mirroring events.ts
// / timeline.ts. The frontmatter is a fixed, scalar-plus-string-array set, so it
// is hand-rolled rather than pulling in a YAML dependency (keeps the no-dep,
// pure-TS discipline). `id` is the authoritative identity — the filename is only
// a human convenience (vault.ts).
//
// Round-trip contract: `parseItem(serializeItem(item))` is `item`, **modulo
// comment ids** — comment `id`s are not serialized (they are opaque and rarely
// cross-referenced), so `parseItem` mints fresh ones. `createdAt` / `updatedAt`
// / `archivedAt` are kept as their stored ISO strings verbatim (no reformatting).

import { newString } from "../lib/hqid7";
import type { CommentEntry, Horizon, Size, Status, TaskItem } from "./types";

// --- Frontmatter scalar encoding -------------------------------------------

// Quote a string value when leaving it bare would be ambiguous or would break
// the `key: value` line grammar: empty, a reserved literal, something that
// looks like a number, has edge whitespace, or contains structural characters.
// Quoting uses JSON string syntax so escaping/unescaping is a single JSON call.
function needsQuote(s: string): boolean {
  return (
    s === "" ||
    s === "null" ||
    s === "true" ||
    s === "false" ||
    /^\s|\s$/.test(s) ||
    /[:#"\n[\]]/.test(s) ||
    /^-?\d/.test(s)
  );
}

function emitString(s: string): string {
  return needsQuote(s) ? JSON.stringify(s) : s;
}

// Decode a bare-or-quoted scalar to its string value, or `null` for the literal.
function decodeString(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('"')) return JSON.parse(t) as string;
  return t;
}

function decodeNullable(raw: string): string | null {
  return raw.trim() === "null" ? null : decodeString(raw);
}

// --- Frontmatter tag-array encoding ----------------------------------------

// A tag is quoted when it contains a comma, a closing bracket, whitespace, or a
// quote — i.e. anything that would confuse the `[a, b]` grammar.
function emitTag(s: string): string {
  return s === "" || /[,\]\s"]/.test(s) ? JSON.stringify(s) : s;
}

function emitTags(tags: string[]): string {
  return `[${tags.map(emitTag).join(", ")}]`;
}

// Parse `[a, b]` (values bare or JSON-quoted) into a string array. A small
// hand-rolled tokenizer so commas inside quoted values don't split.
function parseTags(raw: string): string[] {
  const t = raw.trim();
  if (!t.startsWith("[") || !t.endsWith("]")) return [];
  const inner = t.slice(1, -1);
  const out: string[] = [];
  let i = 0;
  while (i < inner.length) {
    while (i < inner.length && /\s/.test(inner[i])) i++;
    if (i >= inner.length) break;
    if (inner[i] === '"') {
      // Find the matching unescaped close quote, then JSON-parse the slice.
      let j = i + 1;
      while (j < inner.length) {
        if (inner[j] === "\\") {
          j += 2;
          continue;
        }
        if (inner[j] === '"') break;
        j++;
      }
      out.push(JSON.parse(inner.slice(i, j + 1)) as string);
      i = j + 1;
      while (i < inner.length && inner[i] !== ",") i++;
      i++; // skip the comma
    } else {
      let j = i;
      while (j < inner.length && inner[j] !== ",") j++;
      out.push(inner.slice(i, j).trim());
      i = j + 1;
    }
  }
  return out;
}

// --- Comments round-trip ----------------------------------------------------
//
// `- <ISO createdAt> <body>` with multi-line bodies indented two spaces under
// the bullet (same continuation rule as export/dailyLog.ts). CommentEntry `id` is
// intentionally not serialized — `parseItem` mints fresh ids (documented
// lossiness). A new comment is a line starting with `- ` at column 0; any other
// (indented or blank) line is a continuation of the current comment's body.
function commentToMarkdown(c: CommentEntry): string {
  const [first = "", ...rest] = c.body.split("\n");
  const head = `- ${c.createdAt} ${first}`;
  if (rest.length === 0) return head;
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

function parseComments(section: string): CommentEntry[] {
  const out: CommentEntry[] = [];
  let current: { createdAt: string; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    out.push({
      id: newString(),
      createdAt: current.createdAt,
      body: current.lines.join("\n"),
    });
    current = null;
  };
  for (const line of section.split("\n")) {
    const m = /^- (\S+)(?: (.*))?$/.exec(line);
    if (m) {
      flush();
      current = { createdAt: m[1], lines: [m[2] ?? ""] };
    } else if (current) {
      // Continuation: drop up to two leading spaces of indentation.
      current.lines.push(line.replace(/^ {1,2}/, ""));
    }
  }
  flush();
  return out;
}

// --- Body sections ----------------------------------------------------------

// Trim the framing blank lines a section is wrapped in (leading newlines after
// the header, trailing whitespace before the next), leaving the content. Edge
// whitespace inside description/notes is not preserved (documented lossiness).
function trimSection(text: string): string {
  return text.replace(/^\n+/, "").replace(/\s+$/, "");
}

// --- Public API -------------------------------------------------------------

export function serializeItem(item: TaskItem): string {
  const frontmatter = [
    "---",
    `id: ${item.id}`,
    `title: ${emitString(item.title)}`,
    `status: ${item.status}`,
    `horizon: ${item.horizon}`,
    `size: ${item.size === null ? "null" : item.size}`,
    `starred: ${item.starred}`,
    `tags: ${emitTags(item.tags)}`,
    `parentId: ${item.parentId === null ? "null" : emitString(item.parentId)}`,
    `createdAt: ${item.createdAt}`,
    `updatedAt: ${item.updatedAt}`,
    `archivedAt: ${item.archivedAt === null ? "null" : item.archivedAt}`,
    `waitingSince: ${item.waitingSince == null ? "null" : item.waitingSince}`,
    "---",
  ].join("\n");

  const comments = item.comments.map(commentToMarkdown).join("\n");

  return [
    frontmatter,
    "",
    "## Description",
    "",
    item.description,
    "",
    "## Notes",
    "",
    item.notes,
    "",
    "## Comments",
    "",
    comments,
    "",
  ].join("\n");
}

export function parseItem(md: string): TaskItem {
  // Split off the frontmatter block (between the first two `---` fences).
  const fmMatch = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(md);
  if (!fmMatch) throw new Error("parseItem: missing frontmatter");
  const [, fmBlock, body] = fmMatch;

  const fm = new Map<string, string>();
  for (const line of fmBlock.split("\n")) {
    const sep = line.indexOf(": ");
    if (sep < 0) {
      // A bare `key:` (e.g. an empty value) — tolerate it.
      const bare = line.indexOf(":");
      if (bare > 0) fm.set(line.slice(0, bare).trim(), "");
      continue;
    }
    fm.set(line.slice(0, sep).trim(), line.slice(sep + 2));
  }

  const need = (key: string): string => {
    const v = fm.get(key);
    if (v === undefined) throw new Error(`parseItem: missing field ${key}`);
    return v;
  };

  // Carve the body into its named sections. Headers are exact `## Name` lines.
  const sections: Record<string, string> = {};
  let currentHeader: string | null = null;
  let buffer: string[] = [];
  const commit = () => {
    if (currentHeader) sections[currentHeader] = buffer.join("\n");
    buffer = [];
  };
  // `Detail` / `Wiki` are the pre-rename header spellings — still read so older
  // vault files round-trip; serializeItem now emits `Description` / `Notes` (the
  // next save rewrites the file to the new headers).
  for (const line of body.split("\n")) {
    const h = /^## (Description|Detail|Notes|Wiki|Comments)$/.exec(line);
    if (h) {
      commit();
      currentHeader = h[1];
    } else if (currentHeader) {
      buffer.push(line);
    }
  }
  commit();

  return {
    id: need("id"),
    title: decodeString(need("title")),
    description: trimSection(sections.Description ?? sections.Detail ?? ""),
    notes: trimSection(sections.Notes ?? sections.Wiki ?? ""),
    comments: parseComments(trimSection(sections.Comments ?? "")),
    status: decodeString(need("status")) as Status,
    horizon: decodeString(need("horizon")) as Horizon,
    archivedAt: decodeNullable(need("archivedAt")),
    // Added after the first file-tree cut — tolerate older files that omit it.
    waitingSince: fm.has("waitingSince")
      ? decodeNullable(need("waitingSince"))
      : null,
    starred: decodeString(need("starred")) === "true",
    size: (fm.get("size")?.trim() === "null"
      ? null
      : decodeString(need("size"))) as Size,
    tags: parseTags(need("tags")),
    parentId: decodeNullable(need("parentId")),
    createdAt: decodeString(need("createdAt")),
    updatedAt: decodeString(need("updatedAt")),
  };
}
