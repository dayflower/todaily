// Shared Markdown serialization primitives.
//
// The hand-rolled frontmatter / tag-array / comment helpers that the per-entity
// serializers (itemMarkdown.ts / dailyTaskMarkdown.ts / wikiMarkdown.ts) all need.
// Previously each file carried its own copy; they are centralized here so the
// escaping rules and comment format have a single source of truth. No Node / DOM
// imports, so this stays pure-TS and shared across bundles, mirroring events.ts /
// timeline.ts.

import { newString } from "../lib/hqid7";
import type { CommentEntry, EntryLog } from "./types";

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

// --- Frontmatter scalar decoding -------------------------------------------

// Decode a bare-or-quoted scalar to its string value (the inverse of
// `emitString` — quoted values are JSON strings).
export function decodeString(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('"')) return JSON.parse(t) as string;
  return t;
}

// Like `decodeString`, but the bare `null` literal decodes to `null`.
export function decodeNullable(raw: string): string | null {
  return raw.trim() === "null" ? null : decodeString(raw);
}

// Split a leading `---\n...\n---` frontmatter block off a document: group 1 is
// the block's inner lines, group 2 the rest of the document (the `\n?` eats
// exactly one newline after the closing fence). Shared by the entity parsers
// (itemMarkdown / wikiMarkdown); no `/g`, so the instance is stateless.
export const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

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

// --- Per-entity log round-trip ----------------------------------------------
//
// An entity's `logs[]` (comments interleaved with read-only system milestones —
// SPEC#timeline) serializes one bullet per entry:
//   - comment: `- <ISO createdAt> [⭐ ]<body>`, multi-line bodies indented two
//     spaces under the bullet (same continuation rule as export/dailyLog.ts). A
//     comment's one-level thread of replies follows as nested bullets indented
//     two spaces (`  - <ISO> [⭐ ]<body>`, their own continuations four spaces).
//   - system:  `- <ISO createdAt> ℹ️ <message>` (same ℹ️ marker as the daily-log
//     timeline export). Lossy by design (SPEC#persistence): only `message`
//     round-trips — `type` / `link` are dropped, recovered nowhere (the Timeline
//     copy keeps them).
// The `⭐ ` prefix records the "favorite" mark (SPEC#timeline) on a comment or
// reply. Accepted edge-case lossiness: a comment / reply body that itself begins
// with `ℹ️ ` or `⭐ ` round-trips as a system line / a favorite (the markers are
// claimed). Entry `id`s and `editedAt` are intentionally not serialized — parsers
// mint fresh ids and drop `editedAt` (documented lossiness). A new entry is a
// line starting with `- ` at column 0; a reply is a `  - <ISO> …` bullet; any
// other (indented or blank) line is a continuation of the current body.

// The `ℹ️ ` prefix that marks a serialized system entry's body, and the `⭐ `
// prefix that marks a favorite comment / reply. Exported so the daily-log
// timeline serializer (timelineMarkdown.ts) emits the same markers.
export const SYSTEM_MARKER = "ℹ️ ";
export const FAVORITE_MARKER = "⭐ ";

// Render a comment / reply body to a bullet head + indented continuation lines.
// `bullet` is the leading "- " (with any reply indentation); `contIndent` is the
// continuation indent. A favorite gets the ⭐ prefix right after the timestamp.
function bodyLines(
  bullet: string,
  contIndent: string,
  createdAt: string,
  body: string,
  important: boolean | undefined,
): string[] {
  const mark = important ? FAVORITE_MARKER : "";
  const [first = "", ...rest] = body.split("\n");
  return [
    `${bullet}${createdAt} ${mark}${first}`,
    ...rest.map((l) => `${contIndent}${l}`),
  ];
}

export function entryLogToMarkdown(entry: EntryLog): string {
  if (entry.kind === "system") {
    return `- ${entry.createdAt} ${SYSTEM_MARKER}${entry.message}`;
  }
  const out = bodyLines(
    "- ",
    "  ",
    entry.createdAt,
    entry.body,
    entry.important,
  );
  for (const reply of entry.replies ?? []) {
    out.push(
      ...bodyLines(
        "  - ",
        "    ",
        reply.createdAt,
        reply.body,
        reply.important,
      ),
    );
  }
  return out.join("\n");
}

// A bullet's accumulated lines while parsing, plus its timestamp.
type Accum = { createdAt: string; lines: string[] };

// Split a parsed body off its `⭐ ` prefix, returning the favorite flag.
function takeFavorite(body: string): { body: string; important: boolean } {
  return body.startsWith(FAVORITE_MARKER)
    ? { body: body.slice(FAVORITE_MARKER.length), important: true }
    : { body, important: false };
}

export function parseLogs(section: string): EntryLog[] {
  const out: EntryLog[] = [];
  let current: Accum | null = null;
  let replies: CommentEntry[] = [];
  let currentReply: Accum | null = null;

  const flushReply = () => {
    if (!currentReply) return;
    const { body, important } = takeFavorite(currentReply.lines.join("\n"));
    const reply: CommentEntry = {
      id: newString(),
      createdAt: currentReply.createdAt,
      body,
    };
    if (important) reply.important = true;
    replies.push(reply);
    currentReply = null;
  };
  const flush = () => {
    flushReply();
    if (!current) return;
    const raw = current.lines.join("\n");
    if (raw.startsWith(SYSTEM_MARKER)) {
      out.push({
        kind: "system",
        id: newString(),
        createdAt: current.createdAt,
        message: raw.slice(SYSTEM_MARKER.length),
      });
    } else {
      // Comments omit the `kind` discriminator on disk (absent ⇒ comment), and
      // `important` / `replies` are added only when present, so a plain comment
      // stays `{ id, createdAt, body }` — keeping the round-trip identity the
      // entity codecs assert.
      const { body, important } = takeFavorite(raw);
      const comment: CommentEntry = {
        id: newString(),
        createdAt: current.createdAt,
        body,
      };
      if (important) comment.important = true;
      if (replies.length) comment.replies = replies;
      out.push(comment);
    }
    current = null;
    replies = [];
  };

  for (const line of section.split("\n")) {
    const top = /^- (\S+)(?: (.*))?$/.exec(line);
    if (top) {
      flush();
      current = { createdAt: top[1], lines: [top[2] ?? ""] };
      continue;
    }
    // A reply bullet: two-space-indented `- ` whose first token is an ISO
    // timestamp. Requiring the timestamp shape keeps a comment body's own
    // `  - item` markdown list from being mistaken for a reply.
    const rep = current
      ? /^ {2}- (\d{4}-\d{2}-\d{2}T\S*)(?: (.*))?$/.exec(line)
      : null;
    if (rep) {
      flushReply();
      currentReply = { createdAt: rep[1], lines: [rep[2] ?? ""] };
      continue;
    }
    if (currentReply) {
      // Reply continuation: drop up to four leading spaces of indentation.
      currentReply.lines.push(line.replace(/^ {1,4}/, ""));
    } else if (current) {
      // Comment continuation: drop up to two leading spaces of indentation.
      current.lines.push(line.replace(/^ {1,2}/, ""));
    }
  }
  flush();
  return out;
}
