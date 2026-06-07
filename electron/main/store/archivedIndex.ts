// Archived index — todo/archived.md (PLAN-FILE-STORAGE Phase 3.3).
//
// `archived.md` is an **index only**: a link plus the minimal info the Archived
// view needs (`archivedAt`, `title`, file path), newest-archived first. The full
// content stays in the per-item file (memo §3 decision 1) — frozen status / size
// / tags are deliberately not stored here. The canonical `id` is embedded in an
// HTML comment so reading the index needs no per-row file read.
//
// Row grammar: `- <archivedAt> [<title>](<relative-path>) <!-- <id> -->`

import { readFile } from "node:fs/promises";
import type { ArchivedRef } from "../../../client/store/types";
import { atomicWrite } from "./atomicWrite";
import type { Vault } from "./vault";

const HEADER = "# Archived";

// Title text for the Markdown link — flatten newlines and neutralize the `]`
// that would close the link early. The title is display-only here (the file's
// frontmatter is authoritative on restore), so this minor mangling is fine.
function linkText(title: string): string {
  return title.replace(/\n/g, " ").replace(/]/g, ")");
}

function rowFor(ref: ArchivedRef): string {
  return `- ${ref.archivedAt} [${linkText(ref.title)}](${ref.path}) <!-- ${ref.id} -->`;
}

const ROW_RE = /^- (\S+) \[(.*)\]\((.*)\) <!-- (.+) -->$/;

function parseRow(line: string): ArchivedRef | null {
  const m = ROW_RE.exec(line);
  if (!m) return null;
  return { archivedAt: m[1], title: m[2], path: m[3], id: m[4] };
}

export async function readArchivedIndex(vault: Vault): Promise<ArchivedRef[]> {
  let raw: string;
  try {
    raw = await readFile(vault.archivedIndexPath(), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const refs: ArchivedRef[] = [];
  for (const line of raw.split("\n")) {
    const ref = parseRow(line);
    if (ref) refs.push(ref);
  }
  return refs;
}

async function writeIndex(vault: Vault, refs: ArchivedRef[]): Promise<void> {
  const body = [HEADER, "", ...refs.map(rowFor), ""].join("\n");
  await atomicWrite(vault.archivedIndexPath(), body);
}

// Prepend a row (newest-first). Idempotent on `id`: re-archiving the same item
// rewrites its row rather than duplicating it (cheap insurance for the migration
// and for partial-failure re-runs).
export async function appendArchived(
  vault: Vault,
  ref: ArchivedRef,
): Promise<void> {
  const existing = (await readArchivedIndex(vault)).filter(
    (r) => r.id !== ref.id,
  );
  await writeIndex(vault, [ref, ...existing]);
}

// Drop an item's row (used by restore). No-op if it is not present.
export async function removeArchived(vault: Vault, id: string): Promise<void> {
  const existing = await readArchivedIndex(vault);
  const next = existing.filter((r) => r.id !== id);
  if (next.length !== existing.length) await writeIndex(vault, next);
}
