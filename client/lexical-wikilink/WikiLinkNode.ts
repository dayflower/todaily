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

import {
  type EditorConfig,
  type LexicalNode,
  type SerializedTextNode,
  TextNode,
} from "lexical";
import {
  WIKILINK_ATTR,
  WIKILINK_NAME_ATTR,
  WIKILINK_NODE_TYPE,
  wikiLinkName,
} from "./constants";

export class WikiLinkNode extends TextNode {
  static getType(): string {
    return WIKILINK_NODE_TYPE;
  }

  static clone(node: WikiLinkNode): WikiLinkNode {
    return new WikiLinkNode(node.__text, node.__key);
  }

  createDOM(config: EditorConfig): HTMLElement {
    const dom = super.createDOM(config);
    dom.setAttribute(WIKILINK_ATTR, "");
    const name = wikiLinkName(this.__text);
    if (name) dom.setAttribute(WIKILINK_NAME_ATTR, name);
    return dom;
  }

  updateDOM(prevNode: this, dom: HTMLElement, config: EditorConfig): boolean {
    const recreate = super.updateDOM(prevNode, dom, config);
    if (!recreate) {
      const name = wikiLinkName(this.__text);
      if (name) dom.setAttribute(WIKILINK_NAME_ATTR, name);
      else dom.removeAttribute(WIKILINK_NAME_ATTR);
    }
    return recreate;
  }

  static importJSON(serializedNode: SerializedTextNode): WikiLinkNode {
    const node = $createWikiLinkNode(serializedNode.text);
    node.setFormat(serializedNode.format);
    node.setDetail(serializedNode.detail);
    node.setMode(serializedNode.mode);
    node.setStyle(serializedNode.style);
    return node;
  }

  exportJSON(): SerializedTextNode {
    return {
      ...super.exportJSON(),
      type: WIKILINK_NODE_TYPE,
      version: 1,
    };
  }

  // The resolved target page name (part before any `|alias`), or null when the
  // text is not (any longer) a well-formed wikilink.
  getName(): string | null {
    return wikiLinkName(this.getLatest().__text);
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
