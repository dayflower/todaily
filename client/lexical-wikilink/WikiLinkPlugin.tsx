// WikiLinkPlugin — live `[[Name]]` recognition + click-to-navigate.
//
// Two node transforms (mirroring the vendored MarkdownLinkPlugin, but far
// simpler): one wraps `[[...]]` typed inside a plain TextNode into a
// WikiLinkNode, the other unwraps a WikiLinkNode back to plain text once its
// content stops being a well-formed wikilink (so backspacing/editing degrades
// cleanly). A root click listener turns a click on the rendered token into an
// `onWikiLinkClick(name)` call. Works in editable and read-only editors alike.

import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createTextNode, type LexicalEditor, TextNode } from "lexical";
import { useEffect } from "react";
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

function useNodeTransforms(editor: LexicalEditor): void {
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    // Plain TextNode → split out a `[[...]]` run and wrap it. WikiLinkNode has
    // its own node type, so it never triggers this transform (no re-wrapping).
    cleanups.push(
      editor.registerNodeTransform(TextNode, (node) => {
        const text = node.getTextContent();
        const match = WIKILINK_MATCH_REGEX.exec(text);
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
        target.replace($createWikiLinkNode(full));
      }),
    );

    // WikiLinkNode whose text is no longer a well-formed wikilink (the user
    // edited it) → degrade to plain text; the TextNode transform may then
    // re-wrap a still-valid `[[...]]` substring.
    cleanups.push(
      editor.registerNodeTransform(WikiLinkNode, (node) => {
        if (!WIKILINK_FULL_REGEX.test(node.getTextContent())) {
          node.replace($createTextNode(node.getTextContent()));
        }
      }),
    );

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [editor]);
}

function useClickToNavigate(
  editor: LexicalEditor,
  onWikiLinkClick: (name: string) => void,
): void {
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest(
        `[${WIKILINK_ATTR}]`,
      ) as HTMLElement | null;
      if (!el) return;
      const name = el.getAttribute(WIKILINK_NAME_ATTR);
      if (!name) return;
      e.preventDefault();
      onWikiLinkClick(name);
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
  }, [editor, onWikiLinkClick]);
}

export default function WikiLinkPlugin({ onWikiLinkClick }: Props): null {
  const [editor] = useLexicalComposerContext();
  useNodeTransforms(editor);
  useClickToNavigate(editor, onWikiLinkClick);
  return null;
}
