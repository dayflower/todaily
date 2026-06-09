// HashtagNode — the inline `#name` token (Todaily hashtag extension).
//
// A thin TextNode subclass whose text content is the literal `#name`. Keeping
// the `#` in the text means Markdown export is automatic (a TextNode serializes
// its text verbatim) and the node degrades gracefully: if the user edits it so
// the text stops being a well-formed hashtag, HashtagPlugin unwraps it (or peels
// off the trailing remainder). The node only adds the stable `data-hashtag` /
// `data-hashtag-name` attributes; styling is left to host CSS (`[data-hashtag]`
// in client/index.css), mirroring the wikilink convention. See WikiLinkNode.

import {
  type EditorConfig,
  type LexicalNode,
  type SerializedTextNode,
  TextNode,
} from "lexical";
import {
  HASHTAG_ATTR,
  HASHTAG_NAME_ATTR,
  HASHTAG_NODE_TYPE,
  hashtagName,
} from "./constants";

export class HashtagNode extends TextNode {
  static getType(): string {
    return HASHTAG_NODE_TYPE;
  }

  static clone(node: HashtagNode): HashtagNode {
    return new HashtagNode(node.__text, node.__key);
  }

  createDOM(config: EditorConfig): HTMLElement {
    const dom = super.createDOM(config);
    dom.setAttribute(HASHTAG_ATTR, "");
    const name = hashtagName(this.__text);
    if (name) dom.setAttribute(HASHTAG_NAME_ATTR, name);
    return dom;
  }

  updateDOM(prevNode: this, dom: HTMLElement, config: EditorConfig): boolean {
    const recreate = super.updateDOM(prevNode, dom, config);
    if (!recreate) {
      const name = hashtagName(this.__text);
      if (name) dom.setAttribute(HASHTAG_NAME_ATTR, name);
      else dom.removeAttribute(HASHTAG_NAME_ATTR);
    }
    return recreate;
  }

  static importJSON(serializedNode: SerializedTextNode): HashtagNode {
    const node = $createHashtagNode(serializedNode.text);
    node.setFormat(serializedNode.format);
    node.setDetail(serializedNode.detail);
    node.setMode(serializedNode.mode);
    node.setStyle(serializedNode.style);
    return node;
  }

  exportJSON(): SerializedTextNode {
    return {
      ...super.exportJSON(),
      type: HASHTAG_NODE_TYPE,
      version: 1,
    };
  }

  // The resolved tag name (part after `#`), or null when the text is not (any
  // longer) a well-formed hashtag.
  getName(): string | null {
    return hashtagName(this.getLatest().__text);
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
