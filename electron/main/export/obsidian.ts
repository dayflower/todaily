// One-way export (PLAN-ELECTRON Phase 5, SPEC §6.2 / §8).
//
// Renders the current items out to a folder as Obsidian-friendly Markdown — one
// note per item with YAML frontmatter — plus a single `todaily-export.json` with
// the raw item array for AI agents. This is **one-way**: reading these files back
// to reconcile internal state is a non-goal (SPEC §1). `ipc`-only; the `local`
// demo and the in-memory store have no filesystem and return `null` instead.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Item } from "../../../client/domain/types";
import type { ExportSummary } from "../../../client/store/types";

// Make a title safe for a filename: strip path separators and characters Windows
// rejects, collapse whitespace, trim. Falls back to the id when nothing remains.
function safeName(title: string, id: string): string {
  const cleaned = title
    .replace(/[/\\?%*:|"<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : id;
}

// YAML scalar — quote anything that isn't a plain word/number so colons, leading
// symbols, etc. don't break the frontmatter.
function yaml(value: string): string {
  return /^[\w.-]+$/.test(value) ? value : JSON.stringify(value);
}

// Render one item to a Markdown note: YAML frontmatter (the structured fields)
// followed by the detail, wiki, and comments as body sections.
function itemToMarkdown(item: Item): string {
  const front: string[] = [
    "---",
    `id: ${item.id}`,
    `title: ${yaml(item.title)}`,
    `status: ${item.status}`,
    `horizon: ${item.horizon}`,
    `starred: ${item.starred}`,
  ];
  if (item.size) front.push(`size: ${item.size}`);
  if (item.tags.length > 0)
    front.push(`tags: [${item.tags.map(yaml).join(", ")}]`);
  if (item.parentId) front.push(`parent: ${item.parentId}`);
  if (item.archivedAt) front.push(`archivedAt: ${item.archivedAt}`);
  front.push(
    `createdAt: ${item.createdAt}`,
    `updatedAt: ${item.updatedAt}`,
    "---",
  );

  const body: string[] = [front.join("\n"), "", `# ${item.title}`];
  if (item.detail.trim()) body.push("", item.detail.trim());
  if (item.wiki.trim()) body.push("", "## Notes", "", item.wiki.trim());
  if (item.comments.length > 0) {
    body.push("", "## Comments");
    for (const c of item.comments) {
      body.push("", `> ${c.createdAt}`, "", c.body.trim());
    }
  }
  return `${body.join("\n")}\n`;
}

// Write every item as a Markdown note into `dir` (created if needed), plus a
// combined JSON dump. Duplicate titles are disambiguated with a numeric suffix so
// no note silently overwrites another. Returns a summary for the toolbar toast.
export async function exportItems(
  items: Item[],
  dir: string,
): Promise<ExportSummary> {
  await mkdir(dir, { recursive: true });

  const used = new Set<string>();
  let fileCount = 0;
  for (const item of items) {
    const base = safeName(item.title, item.id);
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    await writeFile(join(dir, `${name}.md`), itemToMarkdown(item), "utf8");
    fileCount += 1;
  }

  await writeFile(
    join(dir, "todaily-export.json"),
    JSON.stringify(items, null, 2),
    "utf8",
  );
  fileCount += 1;

  return { dir, itemCount: items.length, fileCount };
}
