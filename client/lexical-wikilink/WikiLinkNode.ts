// WikiLinkNode — the inline `[[Name]]` token (Todaily wikilink extension).
//
// A thin TextNode subclass whose text content is the literal `[[Name]]` (or
// `[[Name|alias]]`). Keeping the brackets in the text means Markdown export is
// automatic (a TextNode serializes its text verbatim) and the node degrades
// gracefully: if the user edits it so the text stops being a well-formed
// wikilink, WikiLinkPlugin unwraps it back to a plain TextNode. The node only
// adds the stable `data-wikilink` / `data-wikilink-name` attributes; styling is
// left to host CSS (`[data-wikilink]` in client/index.css), mirroring the
// vendored link nodes' `md-link` convention so the editor theme stays untouched.

import type { LexicalNode, SerializedTextNode } from "lexical";
import {
  applyTextNodeFields,
  InlineTokenNode,
} from "../lexical-shared/InlineTokenNode";
import {
  WIKILINK_ATTR,
  WIKILINK_NAME_ATTR,
  WIKILINK_NODE_TYPE,
  wikiLinkName,
} from "./constants";

export class WikiLinkNode extends InlineTokenNode {
  static getType(): string {
    return WIKILINK_NODE_TYPE;
  }

  static clone(node: WikiLinkNode): WikiLinkNode {
    return new WikiLinkNode(node.__text, node.__key);
  }

  static importJSON(serializedNode: SerializedTextNode): WikiLinkNode {
    return applyTextNodeFields(
      $createWikiLinkNode(serializedNode.text),
      serializedNode,
    );
  }

  protected tokenAttr(): string {
    return WIKILINK_ATTR;
  }

  protected nameAttr(): string {
    return WIKILINK_NAME_ATTR;
  }

  // Resolves the target page name (part before any `|alias`).
  protected extractName(text: string): string | null {
    return wikiLinkName(text);
  }
}

export function $createWikiLinkNode(text: string): WikiLinkNode {
  return new WikiLinkNode(text);
}

export function $isWikiLinkNode(
  node: LexicalNode | null | undefined,
): node is WikiLinkNode {
  return node instanceof WikiLinkNode;
}
