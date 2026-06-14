// WikiLinkPlugin — live `[[Name]]` recognition + click-to-navigate.
//
// Wires the shared inline-token machinery (useInlineTokenTransform): one
// transform wraps `[[...]]` typed inside a plain TextNode into a WikiLinkNode,
// `revalidate` unwraps a WikiLinkNode back to plain text once its content stops
// being a well-formed wikilink (so backspacing/editing degrades cleanly), and a
// root click listener turns a click on the rendered token into an
// `onWikiLinkClick(name)` call. Works in editable and read-only editors alike.

import { $createTextNode } from "lexical";
import { useInlineTokenTransform } from "../lexical-shared/useInlineTokenTransform";
import {
  WIKILINK_ATTR,
  WIKILINK_FULL_REGEX,
  WIKILINK_MATCH_REGEX,
  WIKILINK_NAME_ATTR,
} from "./constants";
import { $createWikiLinkNode, WikiLinkNode } from "./WikiLinkNode";

interface Props {
  // Invoked with the resolved target page name when a wikilink is clicked.
  onWikiLinkClick: (name: string) => void;
}

// WikiLinkNode whose text is no longer a well-formed wikilink (the user edited
// it) → degrade to plain text; the TextNode transform may then re-wrap a
// still-valid `[[...]]` substring.
function revalidate(node: WikiLinkNode): void {
  if (!WIKILINK_FULL_REGEX.test(node.getTextContent())) {
    node.replace($createTextNode(node.getTextContent()));
  }
}

export default function WikiLinkPlugin({ onWikiLinkClick }: Props): null {
  useInlineTokenTransform({
    nodeClass: WikiLinkNode,
    matchRegex: WIKILINK_MATCH_REGEX,
    createNode: $createWikiLinkNode,
    revalidate,
    tokenAttr: WIKILINK_ATTR,
    nameAttr: WIKILINK_NAME_ATTR,
    onClick: onWikiLinkClick,
  });
  return null;
}
