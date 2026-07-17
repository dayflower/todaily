// WikiPage ↔ Markdown (standalone Wiki, SPEC#wiki).
//
// A pure-TS serializer/parser for the per-page Markdown files that back the
// standalone Wiki (`wiki/<slug>.md`). No Node / DOM imports, so it is unit-tested
// in isolation and shared across bundles, mirroring itemMarkdown.ts. The tag-array
// / comment helpers are shared from markdownCodec.ts (like itemMarkdown.ts and
// dailyTaskMarkdown.ts); only the frontmatter field management below is local —
// unlike the Todaily-owned formats it edits single lines inside whatever
// frontmatter block the user's file already carries.
//
// Unlike item/dailyTask files — which Todaily owns end to end — a Wiki file may be
// authored or edited in Obsidian. So the format is deliberately minimal and
// preserves whatever the file already holds:
//
//   - When `tags` and `logs` are both empty AND the page is not starred, the file
//     is `body` **verbatim** (no Todaily frontmatter). Plain pages stay pristine
//     and Obsidian-clean, and any frontmatter the user wrote lives untouched
//     inside `body`.
//   - Otherwise Todaily manages a small, fixed set of things: a single `tags:`
//     line and a single `starred: true` line in the leading frontmatter (the star
//     line is present only while the page is starred), plus a trailing `## Comments`
//     section (which holds the page's `logs[]` — comments plus read-only system
//     milestones). Everything else in the file (including foreign frontmatter keys
//     with arbitrary YAML values) is carried through line-for-line — Todaily only
//     ever rewrites its own `tags:` / `starred:` lines, never other frontmatter.
//
// Round-trip contract: `parseWiki(name, serializeWiki(page))` is `page`, **modulo
// log ids and lossy system entries** (entry ids are not serialized — `parseWiki`
// mints fresh ones; system entries keep only `message` — like itemMarkdown).
//
// Documented lossiness (same spirit as itemMarkdown / dailyTaskMarkdown): a `body`
// whose own content ends with a `## Comments` heading collides with the managed
// section; and a freshly inserted `tags:` line is appended to the end of any
// existing frontmatter block (frontmatter key order is otherwise preserved).

import {
  emitTags,
  entryLogToMarkdown,
  FRONTMATTER_RE,
  parseLogs,
  parseTags,
} from "./markdownCodec";
import type { EntryLog, WikiPage } from "./types";

// --- Frontmatter field management ------------------------------------------
//
// Todaily owns only its own frontmatter lines (`tags:` and `starred:`). These
// helpers insert/replace/extract a single `key: value` line inside whatever
// leading `---\n...\n---` block the body carries (or synthesize one), leaving
// every other frontmatter line — and the body proper — untouched. The
// block-splitting regex itself is shared from markdownCodec.ts.

// Find the index of the `key:` line in a frontmatter block's split lines, or -1.
// Matched on the trimmed line so `key:` at column 0 with optional leading space
// is caught, but a longer key (e.g. `tags_extra:`) is not.
function fieldIndex(lines: string[], key: string): number {
  return lines.findIndex((l) => l.trim().startsWith(`${key}:`));
}

// Inject (or replace) a `key: value` line in `text`'s leading frontmatter. With
// no existing frontmatter, prepend a fresh `---\nkey: value\n---` block.
function setField(text: string, key: string, value: string): string {
  const line = `${key}: ${value}`;
  const m = FRONTMATTER_RE.exec(text);
  if (!m) return `---\n${line}\n---\n\n${text}`;
  const [, fmBlock, rest] = m;
  const lines = fmBlock.split("\n");
  const idx = fieldIndex(lines, key);
  if (idx >= 0) lines[idx] = line;
  else lines.push(line);
  // `rest` already carries the body's own leading separator (the regex's `\n?`
  // ate exactly one newline after the closing fence — we re-add that one `\n`).
  return `---\n${lines.join("\n")}\n---\n${rest}`;
}

// Pull a `key:` line's raw value out of `text`'s leading frontmatter, returning
// the value (trimmed, or null when absent) and the text with that single line
// removed (the frontmatter block is dropped entirely if it held nothing else).
function takeField(
  text: string,
  key: string,
): { value: string | null; body: string } {
  const m = FRONTMATTER_RE.exec(text);
  if (!m) return { value: null, body: text };
  const [, fmBlock, rest] = m;
  const lines = fmBlock.split("\n");
  const idx = fieldIndex(lines, key);
  if (idx < 0) return { value: null, body: text };
  const value = lines[idx].slice(lines[idx].indexOf(":") + 1).trim();
  lines.splice(idx, 1);
  if (lines.length === 0) {
    // The frontmatter held only this line — drop the block and the blank line
    // that followed it, restoring the pristine body.
    return { value, body: rest.replace(/^\n/, "") };
  }
  return { value, body: `---\n${lines.join("\n")}\n---\n${rest}` };
}

// `tags:` convenience wrappers over the generic field helpers.
function withTags(text: string, tags: string[]): string {
  return setField(text, "tags", emitTags(tags));
}
function extractTags(text: string): { tags: string[]; body: string } {
  const { value, body } = takeField(text, "tags");
  return { tags: value === null ? [] : parseTags(value), body };
}

// --- Public API -------------------------------------------------------------

export function serializeWiki(page: WikiPage): string {
  const hasTags = page.tags.length > 0;
  const hasLogs = page.logs.length > 0;
  const starred = page.starred === true;
  // Clean passthrough: no Todaily frontmatter / section for a plain page. An
  // unstarred page with no tags/comments stays its body verbatim.
  if (!hasTags && !hasLogs && !starred) return page.body;

  // Managed frontmatter lines, in a stable order (tags before starred).
  let head = page.body;
  if (hasTags) head = withTags(head, page.tags);
  if (starred) head = setField(head, "starred", "true");
  if (!hasLogs) return head;

  const logs = page.logs.map(entryLogToMarkdown).join("\n");
  return `${head}\n\n## Comments\n\n${logs}\n`;
}

export function parseWiki(name: string, raw: string): WikiPage {
  // Split off a trailing `## Comments` section (the last such heading at column
  // 0). Everything before it is the body-plus-frontmatter.
  let body = raw;
  let logs: EntryLog[] = [];
  const lines = raw.split("\n");
  const headerIdx = lines.lastIndexOf("## Comments");
  if (headerIdx >= 0) {
    // Strip only the single `\n` the `## Comments` separator contributes (see
    // `serializeWiki`'s `\n\n` join), not all trailing whitespace — so the body's
    // own intentional trailing blank lines survive the round-trip.
    body = lines.slice(0, headerIdx).join("\n").replace(/\n$/, "");
    logs = parseLogs(
      lines
        .slice(headerIdx + 1)
        .join("\n")
        .replace(/^\n+/, "")
        .replace(/\s+$/, ""),
    );
  }

  // Extract the managed frontmatter lines in turn; whichever removal empties the
  // block drops it, restoring the pristine body (order-independent by key).
  const afterTags = extractTags(body);
  const { value: starVal, body: cleanBody } = takeField(
    afterTags.body,
    "starred",
  );
  return {
    name,
    body: cleanBody,
    tags: afterTags.tags,
    logs,
    starred: starVal === "true",
  };
}
