// Todaily hashtag extension — shared constants.
//
// A hashtag is a `#name` inline token typed into the activity-log composer (and
// recognized in every Markdown editor) that the activity log uses to filter the
// day's timeline. This lives Todaily-side (not in the vendored lexical-markdown
// editor); the editor only exposes the generic extension seams the
// node/plugin/transformer plug into. Mirrors client/lexical-wikilink.

// Lexical node `type` string. Persisted in serialized editor state, so it must
// stay stable. Namespaced to avoid colliding with the editor's own node types.
export const HASHTAG_NODE_TYPE = "todaily-hashtag";

// Stable `data-*` attribute the node always emits; the plugin's click handler
// and host CSS (`[data-hashtag]` in index.css) target this instead of a class.
export const HASHTAG_ATTR = "data-hashtag";
// Carries the resolved tag name (the part after `#`).
export const HASHTAG_NAME_ATTR = "data-hashtag-name";

// Matches a whole `#name` token (anchored). Used to validate a node's text and
// to extract the tag name. The name is one-or-more letters/numbers/`_`/`-`
// (Unicode-aware), so non-ASCII tags work.
export const HASHTAG_FULL_REGEX = /^#([\p{L}\p{N}_-]+)$/u;
// Finds the first `#name` inside a run of plain text (live typing / paste). The
// zero-width lookbehind `(?<=^|\s)` requires the `#` to follow start-of-string
// or whitespace (so `C#` does NOT match) WITHOUT consuming the boundary char, so
// `match.index` lands on the `#` and `match[0]` is exactly `#name`. This also
// keeps it distinct from a Markdown heading (`# foo` has a space after `#`, so a
// letter never follows the `#` directly).
export const HASHTAG_MATCH_REGEX = /(?<=^|\s)#([\p{L}\p{N}_-]+)/u;

// The tag name of a full `#name` token (the part after `#`), or null if the text
// is not (any longer) a well-formed hashtag (e.g. mid-edit, or just `#`).
export function hashtagName(fullText: string): string | null {
  const m = HASHTAG_FULL_REGEX.exec(fullText);
  return m ? m[1] : null;
}
