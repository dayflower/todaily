// HashtagPlugin — live `#name` recognition + click-to-act.
//
// Mirrors WikiLinkPlugin, with one divergence for the open-ended token. Two node
// transforms: one wraps a `#name` run typed inside a plain TextNode into a
// HashtagNode; the other revalidates a HashtagNode after an edit. Unlike a
// wikilink (closed by `]]`), a hashtag has no closing delimiter, so when its
// text stops being a clean `#name` we peel off the still-valid `#name` prefix
// and spill the remainder back to plain text (rather than unwrapping the whole
// node), keeping the cursor-adjacent tag highlighted as the user keeps typing. A
// root click listener turns a click on the rendered token into an
// `onHashtagClick(name)` call. Works in editable and read-only editors alike.

import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createTextNode, type LexicalEditor, TextNode } from "lexical";
import { useEffect } from "react";
import {
  HASHTAG_ATTR,
  HASHTAG_FULL_REGEX,
  HASHTAG_MATCH_REGEX,
  HASHTAG_NAME_ATTR,
} from "./constants";
import { $createHashtagNode, HashtagNode } from "./HashtagNode";

interface Props {
  // Invoked with the resolved tag name (without `#`) when a hashtag is clicked.
  onHashtagClick: (tag: string) => void;
}

// Longest valid `#name` prefix from the start of a string (the leading run of a
// hash + tag chars). Used to peel a clean tag off an edited HashtagNode.
const HASHTAG_PREFIX_REGEX = /^#[\p{L}\p{N}_-]+/u;

function useNodeTransforms(editor: LexicalEditor): void {
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    // Plain TextNode → split out a `#name` run and wrap it. HashtagNode has its
    // own node type, so it never triggers this transform (no re-wrapping). The
    // lookbehind keeps `match.index` on the `#`, so the geometry matches
    // WikiLinkPlugin's exactly (the leading boundary char is not consumed).
    cleanups.push(
      editor.registerNodeTransform(TextNode, (node) => {
        const text = node.getTextContent();
        const match = HASHTAG_MATCH_REGEX.exec(text);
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
        target.replace($createHashtagNode(full));
      }),
    );

    // HashtagNode whose text is no longer a clean `#name` (the user edited it):
    // if a valid `#name` prefix remains (e.g. typed a space → "#foo bar"), keep
    // that prefix a HashtagNode and spill the remainder to plain text (the
    // TextNode transform then re-scans it). Otherwise (e.g. backspaced the `#`)
    // degrade the whole node to plain text. Growth ("#foo" → "#foobar") stays a
    // valid `#name`, so this transform leaves it untouched.
    cleanups.push(
      editor.registerNodeTransform(HashtagNode, (node) => {
        const text = node.getTextContent();
        if (HASHTAG_FULL_REGEX.test(text)) return;
        const m = HASHTAG_PREFIX_REGEX.exec(text);
        if (m && m[0].length > 1 && m[0].length < text.length) {
          const [, tail] = node.splitText(m[0].length);
          tail.replace($createTextNode(tail.getTextContent()));
        } else {
          node.replace($createTextNode(text));
        }
      }),
    );

    return () => {
      for (const fn of cleanups) fn();
    };
  }, [editor]);
}

function useClickToAct(
  editor: LexicalEditor,
  onHashtagClick: (tag: string) => void,
): void {
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest(
        `[${HASHTAG_ATTR}]`,
      ) as HTMLElement | null;
      if (!el) return;
      const name = el.getAttribute(HASHTAG_NAME_ATTR);
      if (!name) return;
      e.preventDefault();
      onHashtagClick(name);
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
  }, [editor, onHashtagClick]);
}

export default function HashtagPlugin({ onHashtagClick }: Props): null {
  const [editor] = useLexicalComposerContext();
  useNodeTransforms(editor);
  useClickToAct(editor, onHashtagClick);
  return null;
}
