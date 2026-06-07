// Todaily wikilink extension — shared constants.
//
// A wikilink is the Obsidian-style `[[Name]]` (or `[[Name|alias]]`) inline
// token that links to a standalone Wiki page. This lives Todaily-side (not in
// the vendored lexical-markdown editor); the editor only exposes the generic
// extension seams the node/plugin/transformer plug into.

// Lexical node `type` string. Persisted in serialized editor state, so it must
// stay stable. Namespaced to avoid colliding with the editor's own node types.
export const WIKILINK_NODE_TYPE = "todaily-wikilink";

// Stable `data-*` attribute the node always emits; the plugin's click handler
// and host CSS (`[data-wikilink]` in index.css) target this instead of a class.
export const WIKILINK_ATTR = "data-wikilink";
// Carries the resolved target page name (the part before any `|alias`).
export const WIKILINK_NAME_ATTR = "data-wikilink-name";

// Matches a whole `[[...]]` token (inner = anything but `]` or newline). Used to
// validate a node's text and to extract the inner content.
export const WIKILINK_FULL_REGEX = /^\[\[([^\]\n]+)\]\]$/;
// Finds the first `[[...]]` inside a run of plain text (live typing / paste).
export const WIKILINK_MATCH_REGEX = /\[\[([^\]\n]+)\]\]/;

// Resolve a wikilink's inner content into its target page name and optional
// display alias: `Foo` → { name: "Foo" }, `Foo|Bar` → { name: "Foo", alias:
// "Bar" }. Mirrors the `[[stem|title]]` shape the daily-log export already
// emits (export/dailyLog.ts). Both parts are trimmed.
export function parseWikiTarget(inner: string): {
  name: string;
  alias?: string;
} {
  const bar = inner.indexOf("|");
  if (bar < 0) return { name: inner.trim() };
  return {
    name: inner.slice(0, bar).trim(),
    alias: inner.slice(bar + 1).trim(),
  };
}

// The target page name of a full `[[...]]` token, or null if the text is not a
// well-formed wikilink (e.g. mid-edit). Empty target → null too.
export function wikiLinkName(fullText: string): string | null {
  const m = WIKILINK_FULL_REGEX.exec(fullText);
  if (!m) return null;
  const { name } = parseWikiTarget(m[1]);
  return name === "" ? null : name;
}
