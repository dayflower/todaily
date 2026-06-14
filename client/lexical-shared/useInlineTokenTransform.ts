// useInlineTokenTransform — shared live-recognition + click wiring for Todaily's
// inline tokens (wikilink / hashtag).
//
// Two node transforms plus a root click listener, mirroring the vendored
// MarkdownLinkPlugin but far simpler. Transform 1 (plain TextNode → wrap a
// matched run into the custom node) and the click handler are identical across
// tokens, so they live here. Transform 2 (revalidate the custom node after an
// edit) diverges — a wikilink unwraps wholesale once `]]` is gone, a hashtag
// peels off its still-valid `#name` prefix — so it is injected as `revalidate`.

import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { type Klass, type LexicalEditor, TextNode } from "lexical";
import { useEffect } from "react";

interface InlineTokenTransformConfig<T extends TextNode> {
  // The custom node class (registerNodeTransform target for revalidation).
  nodeClass: Klass<T>;
  // Finds the first token run inside a run of plain text (live typing / paste).
  matchRegex: RegExp;
  // Wraps a matched token run into the custom node.
  createNode: (text: string) => T;
  // Revalidate a custom node whose text was edited (the divergent transform).
  revalidate: (node: T) => void;
  // The marker attribute the rendered node carries (e.g. `data-wikilink`).
  tokenAttr: string;
  // The attribute carrying the resolved name (e.g. `data-wikilink-name`).
  nameAttr: string;
  // Invoked with the resolved name when a rendered token is clicked.
  onClick: (name: string) => void;
}

function useNodeTransforms<T extends TextNode>(
  editor: LexicalEditor,
  nodeClass: Klass<T>,
  matchRegex: RegExp,
  createNode: (text: string) => T,
  revalidate: (node: T) => void,
): void {
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    // Plain TextNode → split out a matched run and wrap it. The custom node has
    // its own node type, so it never triggers this transform (no re-wrapping).
    cleanups.push(
      editor.registerNodeTransform(TextNode, (node) => {
        const text = node.getTextContent();
        const match = matchRegex.exec(text);
        if (!match) return;
        const full = match[0];
        const start = match.index;
        const end = start + full.length;
        let target: TextNode;
        if (start === 0) {
          [target] = node.splitText(end);
        } else {
          [, target] = node.splitText(start, end);
        }
        target.replace(createNode(full));
      }),
    );

    // Custom node whose text is no longer well-formed (the user edited it) →
    // delegate to the token-specific degradation strategy.
    cleanups.push(editor.registerNodeTransform(nodeClass, revalidate));

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [editor, nodeClass, matchRegex, createNode, revalidate]);
}

function useClickToAct(
  editor: LexicalEditor,
  tokenAttr: string,
  nameAttr: string,
  onClick: (name: string) => void,
): void {
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest(
        `[${tokenAttr}]`,
      ) as HTMLElement | null;
      if (!el) return;
      const name = el.getAttribute(nameAttr);
      if (!name) return;
      e.preventDefault();
      onClick(name);
    };

    const removeRootListener = editor.registerRootListener(
      (rootElement, prevRootElement) => {
        prevRootElement?.removeEventListener("click", handleClick);
        rootElement?.addEventListener("click", handleClick);
      },
    );

    return () => {
      removeRootListener();
    };
  }, [editor, tokenAttr, nameAttr, onClick]);
}

export function useInlineTokenTransform<T extends TextNode>({
  nodeClass,
  matchRegex,
  createNode,
  revalidate,
  tokenAttr,
  nameAttr,
  onClick,
}: InlineTokenTransformConfig<T>): void {
  const [editor] = useLexicalComposerContext();
  useNodeTransforms(editor, nodeClass, matchRegex, createNode, revalidate);
  useClickToAct(editor, tokenAttr, nameAttr, onClick);
}
