// HashtagNode — the inline `#name` token (Todaily hashtag extension).
//
// A thin TextNode subclass whose text content is the literal `#name`. Keeping
// the `#` in the text means Markdown export is automatic (a TextNode serializes
// its text verbatim) and the node degrades gracefully: if the user edits it so
// the text stops being a well-formed hashtag, HashtagPlugin unwraps it (or peels
// off the trailing remainder). The node only adds the stable `data-hashtag` /
// `data-hashtag-name` attributes; styling is left to host CSS (`[data-hashtag]`
// in client/index.css), mirroring the wikilink convention. See WikiLinkNode.

import type { LexicalNode, SerializedTextNode } from "lexical";
import {
  applyTextNodeFields,
  InlineTokenNode,
} from "../lexical-shared/InlineTokenNode";
import {
  HASHTAG_ATTR,
  HASHTAG_NAME_ATTR,
  HASHTAG_NODE_TYPE,
  hashtagName,
} from "./constants";

export class HashtagNode extends InlineTokenNode {
  static getType(): string {
    return HASHTAG_NODE_TYPE;
  }

  static clone(node: HashtagNode): HashtagNode {
    return new HashtagNode(node.__text, node.__key);
  }

  static importJSON(serializedNode: SerializedTextNode): HashtagNode {
    return applyTextNodeFields(
      $createHashtagNode(serializedNode.text),
      serializedNode,
    );
  }

  protected tokenAttr(): string {
    return HASHTAG_ATTR;
  }

  protected nameAttr(): string {
    return HASHTAG_NAME_ATTR;
  }

  // Resolves the tag name (part after `#`).
  protected extractName(text: string): string | null {
    return hashtagName(text);
  }
}

export function $createHashtagNode(text: string): HashtagNode {
  return new HashtagNode(text);
}

export function $isHashtagNode(
  node: LexicalNode | null | undefined,
): node is HashtagNode {
  return node instanceof HashtagNode;
}
