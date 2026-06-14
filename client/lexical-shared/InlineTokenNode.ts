// InlineTokenNode — shared base for Todaily's inline `TextNode` tokens.
//
// Both the wikilink (`[[Name]]`) and hashtag (`#name`) extensions are thin
// TextNode subclasses whose text content is the literal token. Keeping the
// markers in the text means Markdown export is automatic (a TextNode serializes
// its text verbatim) and the node degrades gracefully when edited (the plugin
// unwraps it). The only per-token differences are the stable `data-*` attribute
// names and the function that resolves the display name from the text — exposed
// here as three small instance hooks. Static `getType` / `clone` / `importJSON`
// stay on each subclass (Lexical registers and clones per concrete type); the
// shared body of `importJSON` lives in `applyTextNodeFields` below.

import { type EditorConfig, type SerializedTextNode, TextNode } from "lexical";

export abstract class InlineTokenNode extends TextNode {
  // The marker attribute the node always emits (e.g. `data-wikilink`); the
  // plugin's click handler and host CSS target it.
  protected abstract tokenAttr(): string;
  // The attribute carrying the resolved name (e.g. `data-wikilink-name`).
  protected abstract nameAttr(): string;
  // Resolve the display name from the token text, or null when the text is not
  // (any longer) a well-formed token.
  protected abstract extractName(text: string): string | null;

  createDOM(config: EditorConfig): HTMLElement {
    const dom = super.createDOM(config);
    dom.setAttribute(this.tokenAttr(), "");
    const name = this.extractName(this.__text);
    if (name) dom.setAttribute(this.nameAttr(), name);
    return dom;
  }

  updateDOM(prevNode: this, dom: HTMLElement, config: EditorConfig): boolean {
    const recreate = super.updateDOM(prevNode, dom, config);
    if (!recreate) {
      const name = this.extractName(this.__text);
      if (name) dom.setAttribute(this.nameAttr(), name);
      else dom.removeAttribute(this.nameAttr());
    }
    return recreate;
  }

  exportJSON(): SerializedTextNode {
    return {
      ...super.exportJSON(),
      type: this.getType(),
      version: 1,
    };
  }

  // The resolved name, or null when the text is not (any longer) well-formed.
  getName(): string | null {
    return this.extractName(this.getLatest().__text);
  }
}

// Copy the serialized TextNode fields onto a freshly created node — the shared
// body of every subclass's static `importJSON`.
export function applyTextNodeFields<T extends TextNode>(
  node: T,
  serialized: SerializedTextNode,
): T {
  node.setFormat(serialized.format);
  node.setDetail(serialized.detail);
  node.setMode(serialized.mode);
  node.setStyle(serialized.style);
  return node;
}
