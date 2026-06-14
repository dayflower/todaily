// HashtagPlugin — live `#name` recognition + click-to-act.
//
// Mirrors WikiLinkPlugin via the shared inline-token machinery
// (useInlineTokenTransform), with one divergence for the open-ended token.
// Unlike a wikilink (closed by `]]`), a hashtag has no closing delimiter, so
// when its text stops being a clean `#name` `revalidate` peels off the
// still-valid `#name` prefix and spills the remainder back to plain text
// (rather than unwrapping the whole node), keeping the cursor-adjacent tag
// highlighted as the user keeps typing. A root click listener turns a click on
// the rendered token into an `onHashtagClick(name)` call.

import { $createTextNode } from "lexical";
import { useInlineTokenTransform } from "../lexical-shared/useInlineTokenTransform";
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

// HashtagNode whose text is no longer a clean `#name` (the user edited it): if a
// valid `#name` prefix remains (e.g. typed a space → "#foo bar"), keep that
// prefix a HashtagNode and spill the remainder to plain text (the TextNode
// transform then re-scans it). Otherwise (e.g. backspaced the `#`) degrade the
// whole node to plain text. Growth ("#foo" → "#foobar") stays a valid `#name`,
// so this leaves it untouched.
function revalidate(node: HashtagNode): void {
  const text = node.getTextContent();
  if (HASHTAG_FULL_REGEX.test(text)) return;
  const m = HASHTAG_PREFIX_REGEX.exec(text);
  if (m && m[0].length > 1 && m[0].length < text.length) {
    const [, tail] = node.splitText(m[0].length);
    tail.replace($createTextNode(tail.getTextContent()));
  } else {
    node.replace($createTextNode(text));
  }
}

export default function HashtagPlugin({ onHashtagClick }: Props): null {
  useInlineTokenTransform({
    nodeClass: HashtagNode,
    matchRegex: HASHTAG_MATCH_REGEX,
    createNode: $createHashtagNode,
    revalidate,
    tokenAttr: HASHTAG_ATTR,
    nameAttr: HASHTAG_NAME_ATTR,
    onClick: onHashtagClick,
  });
  return null;
}
