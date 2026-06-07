// Markdown ↔ WikiLinkNode transformer (Todaily wikilink extension).
//
// A `text-match` transformer, like the vendored LINK_TRANSFORMER, but simpler:
// a wikilink has no separate URL/label, so the node's own text already is the
// `[[Name]]` literal. Import (on load / paste) wraps a matched run into a
// WikiLinkNode; export writes the literal back. Live typing is handled by the
// node transform in WikiLinkPlugin (this transformer's `regExp` covers the
// shortcut path used by MarkdownShortcutPlugin).

import type { TextMatchTransformer } from "@lexical/markdown";
import type { TextNode } from "lexical";
import { WIKILINK_FULL_REGEX, WIKILINK_MATCH_REGEX } from "./constants";
import {
  $createWikiLinkNode,
  $isWikiLinkNode,
  WikiLinkNode,
} from "./WikiLinkNode";

export const WIKILINK_TRANSFORMER: TextMatchTransformer = {
  type: "text-match",
  dependencies: [WikiLinkNode],
  importRegExp: WIKILINK_MATCH_REGEX,
  regExp: new RegExp(`${WIKILINK_MATCH_REGEX.source}$`),
  export: (node) => {
    if (!$isWikiLinkNode(node)) return null;
    return node.getTextContent();
  },
  replace: (textNode: TextNode, match: RegExpMatchArray) => {
    // match[0] is the whole `[[...]]` token; keep it verbatim as the node text.
    const full = match[0];
    if (!WIKILINK_FULL_REGEX.test(full)) return;
    textNode.replace($createWikiLinkNode(full));
  },
};
