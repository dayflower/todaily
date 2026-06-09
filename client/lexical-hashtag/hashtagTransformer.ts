// Markdown ↔ HashtagNode transformer (Todaily hashtag extension).
//
// A `text-match` transformer, like WIKILINK_TRANSFORMER: a hashtag has no
// separate URL/label, so the node's own text already is the `#name` literal.
// Import (on load / paste) wraps a matched run into a HashtagNode; export writes
// the literal back. Live typing is handled by the node transform in
// HashtagPlugin (this transformer's `regExp` covers the shortcut path used by
// MarkdownShortcutPlugin). The lookbehind in HASHTAG_MATCH_REGEX keeps `match[0]`
// free of the leading boundary char, so `replace` wraps only `#name`.

import type { TextMatchTransformer } from "@lexical/markdown";
import type { TextNode } from "lexical";
import { HASHTAG_FULL_REGEX, HASHTAG_MATCH_REGEX } from "./constants";
import { $createHashtagNode, $isHashtagNode, HashtagNode } from "./HashtagNode";

export const HASHTAG_TRANSFORMER: TextMatchTransformer = {
  type: "text-match",
  dependencies: [HashtagNode],
  importRegExp: HASHTAG_MATCH_REGEX,
  // Rebuild with the `u` flag (HASHTAG_MATCH_REGEX uses `\p{...}` + lookbehind),
  // anchored at end-of-text for the live-typing / shortcut path.
  regExp: new RegExp(`${HASHTAG_MATCH_REGEX.source}$`, "u"),
  export: (node) => {
    if (!$isHashtagNode(node)) return null;
    return node.getTextContent();
  },
  replace: (textNode: TextNode, match: RegExpMatchArray) => {
    // match[0] is the `#name` token (no leading boundary char, thanks to the
    // zero-width lookbehind); keep it verbatim as the node text.
    const full = match[0];
    if (!HASHTAG_FULL_REGEX.test(full)) return;
    textNode.replace($createHashtagNode(full));
  },
};
