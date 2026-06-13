// WikiPage ↔ Markdown (standalone Wiki, SPEC §6.7).
//
// A pure-TS serializer/parser for the per-page Markdown files that back the
// standalone Wiki (`wiki/<slug>.md`). No Node / DOM imports, so it is unit-tested
// in isolation and shared across bundles, mirroring itemMarkdown.ts. The small
// frontmatter / tag-array / comment helpers are duplicated here rather than
// imported (the same per-serializer-duplication convention itemMarkdown.ts and
// meetingMarkdown.ts follow).
//
// Unlike item/meeting files — which Todaily owns end to end — a Wiki file may be
// authored or edited in Obsidian. So the format is deliberately minimal and
// preserves whatever the file already holds:
//
//   - When `tags` AND `comments` are both empty, the file is `body` **verbatim**
//     (no Todaily frontmatter). Plain pages stay pristine and Obsidian-clean, and
//     any frontmatter the user wrote lives untouched inside `body`.
//   - Otherwise Todaily manages exactly two things: a single `tags:` line in the
//     leading frontmatter, and a trailing `## Comments` section. Everything else
//     in the file (including foreign frontmatter keys with arbitrary YAML values)
//     is carried through line-for-line — Todaily only ever rewrites the `tags:`
//     line, never other frontmatter.
//
// Round-trip contract: `parseWiki(name, serializeWiki(page))` is `page`, **modulo
// comment ids** (not serialized — `parseWiki` mints fresh ones, like itemMarkdown).
//
// Documented lossiness (same spirit as itemMarkdown / meetingMarkdown): a `body`
// whose own content ends with a `## Comments` heading collides with the managed
// section; and a freshly inserted `tags:` line is appended to the end of any
// existing frontmatter block (frontmatter key order is otherwise preserved).

import { newString } from "../lib/hqid7";
import type { CommentEntry, WikiPage } from "./types";

// --- Tag-array encoding (mirrors itemMarkdown.ts) --------------------------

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

// --- Comments round-trip (mirrors itemMarkdown.ts) --------------------------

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
      current.lines.push(line.replace(/^ {1,2}/, ""));
    }
  }
  flush();
  return out;
}

// --- Frontmatter `tags:` management ----------------------------------------
//
// Todaily owns only the `tags:` line. These helpers insert/replace/extract it
// inside whatever leading `---\n...\n---` block the body carries (or synthesize
// one), leaving every other frontmatter line — and the body proper — untouched.

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

// Inject (or replace) the `tags:` line in `text`'s leading frontmatter. With no
// existing frontmatter, prepend a fresh `---\ntags: ...\n---` block.
function withTags(text: string, tags: string[]): string {
  const line = `tags: ${emitTags(tags)}`;
  const m = FRONTMATTER_RE.exec(text);
  if (!m) return `---\n${line}\n---\n\n${text}`;
  const [, fmBlock, rest] = m;
  const lines = fmBlock.split("\n");
  const idx = lines.findIndex((l) => /^tags:/.test(l.trim()));
  if (idx >= 0) lines[idx] = line;
  else lines.push(line);
  // `rest` already carries the body's own leading separator (the regex's `\n?`
  // ate exactly one newline after the closing fence — we re-add that one `\n`).
  return `---\n${lines.join("\n")}\n---\n${rest}`;
}

// Pull the `tags:` value out of `text`'s leading frontmatter, returning the tags
// and the text with that single line removed (the frontmatter block is dropped
// entirely if it held nothing else).
function extractTags(text: string): { tags: string[]; body: string } {
  const m = FRONTMATTER_RE.exec(text);
  if (!m) return { tags: [], body: text };
  const [, fmBlock, rest] = m;
  const lines = fmBlock.split("\n");
  const idx = lines.findIndex((l) => /^tags:/.test(l.trim()));
  if (idx < 0) return { tags: [], body: text };
  const tags = parseTags(lines[idx].replace(/^\s*tags:/, ""));
  lines.splice(idx, 1);
  if (lines.length === 0) {
    // The frontmatter held only our `tags:` line — drop the block and the blank
    // line that followed it, restoring the pristine body.
    return { tags, body: rest.replace(/^\n/, "") };
  }
  return { tags, body: `---\n${lines.join("\n")}\n---\n${rest}` };
}

// --- Public API -------------------------------------------------------------

export function serializeWiki(page: WikiPage): string {
  const hasTags = page.tags.length > 0;
  const hasComments = page.comments.length > 0;
  // Clean passthrough: no Todaily frontmatter / section for a plain page.
  if (!hasTags && !hasComments) return page.body;

  const head = hasTags ? withTags(page.body, page.tags) : page.body;
  if (!hasComments) return head;

  const comments = page.comments.map(commentToMarkdown).join("\n");
  return `${head}\n\n## Comments\n\n${comments}\n`;
}

export function parseWiki(name: string, raw: string): WikiPage {
  // Split off a trailing `## Comments` section (the last such heading at column
  // 0). Everything before it is the body-plus-frontmatter.
  let body = raw;
  let comments: CommentEntry[] = [];
  const lines = raw.split("\n");
  const headerIdx = lines.lastIndexOf("## Comments");
  if (headerIdx >= 0) {
    body = lines.slice(0, headerIdx).join("\n").replace(/\s+$/, "");
    comments = parseComments(
      lines
        .slice(headerIdx + 1)
        .join("\n")
        .replace(/^\n+/, "")
        .replace(/\s+$/, ""),
    );
  }

  const { tags, body: cleanBody } = extractTags(body);
  return { name, body: cleanBody, tags, comments };
}
