// TodoItem ↔ Markdown.
//
// A pure-TS serializer/parser for the per-item Markdown files that back the
// file-tree store (todo/YYYY/MM/<created> <title>.md). No Node / DOM imports, so
// it is unit-tested in isolation and shared across bundles, mirroring events.ts
// / timeline.ts. The frontmatter is a fixed, scalar-plus-string-array set, so it
// is hand-rolled rather than pulling in a YAML dependency (keeps the no-dep,
// pure-TS discipline). `id` is the authoritative identity — the filename is only
// a human convenience (vault.ts).
//
// Round-trip contract: `parseItem(serializeItem(item))` is `item`, **modulo log
// ids and lossy system entries** — entry `id`s are not serialized (opaque, rarely
// cross-referenced), so `parseItem` mints fresh ones, and a system log entry keeps
// only its `message` (its `type` / `link` are dropped — SPEC#persistence; the
// Timeline copy is the machine-readable record). `createdAt` / `updatedAt` /
// `archivedAt` are kept as their stored ISO strings verbatim (no reformatting).

import {
  emitString,
  emitTags,
  entryToMarkdown,
  parseLogs,
  parseTags,
} from "./markdownCodec";
import type { Horizon, Size, Status, TodoItem } from "./types";

// --- Frontmatter scalar decoding -------------------------------------------

// Decode a bare-or-quoted scalar to its string value, or `null` for the literal.
function decodeString(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('"')) return JSON.parse(t) as string;
  return t;
}

function decodeNullable(raw: string): string | null {
  return raw.trim() === "null" ? null : decodeString(raw);
}

// --- Body sections ----------------------------------------------------------

// Trim the framing blank lines a section is wrapped in (leading newlines after
// the header, trailing whitespace before the next), leaving the content. Edge
// whitespace inside description/notes is not preserved (documented lossiness).
function trimSection(text: string): string {
  return text.replace(/^\n+/, "").replace(/\s+$/, "");
}

// --- Public API -------------------------------------------------------------

export function serializeItem(item: TodoItem): string {
  const frontmatter = [
    "---",
    `id: ${item.id}`,
    `title: ${emitString(item.title)}`,
    `status: ${item.status}`,
    `horizon: ${item.horizon}`,
    `size: ${item.size === null ? "null" : item.size}`,
    `due: ${item.due === null ? "null" : emitString(item.due)}`,
    `starred: ${item.starred}`,
    `urgent: ${item.urgent}`,
    `important: ${item.important}`,
    `tags: ${emitTags(item.tags)}`,
    `parentId: ${item.parentId === null ? "null" : emitString(item.parentId)}`,
    `createdAt: ${item.createdAt}`,
    `updatedAt: ${item.updatedAt}`,
    `archivedAt: ${item.archivedAt === null ? "null" : item.archivedAt}`,
    `waitingSince: ${item.waitingSince == null ? "null" : item.waitingSince}`,
    `completedAt: ${item.completedAt == null ? "null" : item.completedAt}`,
    `droppedAt: ${item.droppedAt == null ? "null" : item.droppedAt}`,
    "---",
  ].join("\n");

  const logs = item.logs.map(entryToMarkdown).join("\n");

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
    logs,
    "",
  ].join("\n");
}

export function parseItem(md: string): TodoItem {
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
    logs: parseLogs(trimSection(sections.Comments ?? "")),
    status: decodeString(need("status")) as Status,
    horizon: decodeString(need("horizon")) as Horizon,
    archivedAt: decodeNullable(need("archivedAt")),
    // Added after the first file-tree cut — tolerate older files that omit it.
    waitingSince: fm.has("waitingSince")
      ? decodeNullable(need("waitingSince"))
      : null,
    // Added with the end-of-day summary — tolerate older files that omit it.
    completedAt: fm.has("completedAt")
      ? decodeNullable(need("completedAt"))
      : null,
    // Added with the `dropped` status — tolerate older files that omit it.
    droppedAt: fm.has("droppedAt") ? decodeNullable(need("droppedAt")) : null,
    starred: decodeString(need("starred")) === "true",
    // Added with the urgency/importance matrix — tolerate older files that omit
    // them (default to the unset `false`).
    urgent: fm.has("urgent") ? decodeString(need("urgent")) === "true" : false,
    important: fm.has("important")
      ? decodeString(need("important")) === "true"
      : false,
    size: (fm.get("size")?.trim() === "null"
      ? null
      : decodeString(need("size"))) as Size,
    // Added with the free-text due date — tolerate older files that omit it.
    due: fm.has("due") ? decodeNullable(need("due")) : null,
    tags: parseTags(need("tags")),
    parentId: decodeNullable(need("parentId")),
    createdAt: decodeString(need("createdAt")),
    updatedAt: decodeString(need("updatedAt")),
  };
}
