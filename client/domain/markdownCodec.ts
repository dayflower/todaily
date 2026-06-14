// Shared Markdown serialization primitives (REFACTOR-OVERVIEW #1).
//
// The hand-rolled frontmatter / tag-array / comment helpers that the per-entity
// serializers (itemMarkdown.ts / meetingMarkdown.ts / wikiMarkdown.ts) all need.
// Previously each file carried its own copy; they are centralized here so the
// escaping rules and comment format have a single source of truth. No Node / DOM
// imports, so this stays pure-TS and shared across bundles, mirroring events.ts /
// timeline.ts.

import { newString } from "../lib/hqid7";
import type { CommentEntry } from "./types";

// --- Frontmatter scalar encoding -------------------------------------------

// Quote a string value when leaving it bare would be ambiguous or would break
// the `key: value` line grammar: empty, a reserved literal, something that
// looks like a number, has edge whitespace, or contains structural characters.
// Quoting uses JSON string syntax so escaping/unescaping is a single JSON call.
export function needsQuote(s: string): boolean {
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

export function emitString(s: string): string {
  return needsQuote(s) ? JSON.stringify(s) : s;
}

// --- Frontmatter tag-array encoding ----------------------------------------

// A tag is quoted when it contains a comma, a closing bracket, whitespace, or a
// quote — i.e. anything that would confuse the `[a, b]` grammar.
export function emitTag(s: string): string {
  return s === "" || /[,\]\s"]/.test(s) ? JSON.stringify(s) : s;
}

export function emitTags(tags: string[]): string {
  return `[${tags.map(emitTag).join(", ")}]`;
}

// Parse `[a, b]` (values bare or JSON-quoted) into a string array. A small
// hand-rolled tokenizer so commas inside quoted values don't split.
export function parseTags(raw: string): string[] {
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
// intentionally not serialized — parsers mint fresh ids (documented lossiness). A
// new comment is a line starting with `- ` at column 0; any other (indented or
// blank) line is a continuation of the current comment's body.
export function commentToMarkdown(c: CommentEntry): string {
  const [first = "", ...rest] = c.body.split("\n");
  const head = `- ${c.createdAt} ${first}`;
  if (rest.length === 0) return head;
  return [head, ...rest.map((l) => `  ${l}`)].join("\n");
}

export function parseComments(section: string): CommentEntry[] {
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
