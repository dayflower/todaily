// Public API for the Todaily hashtag extension. Consumed by the MarkdownEditor
// adapter (client/components/MarkdownEditor.tsx), which plugs these into the
// vendored editor's generic extension seams. Mirrors client/lexical-wikilink.

export {
  HASHTAG_ATTR,
  HASHTAG_NAME_ATTR,
  HASHTAG_NODE_TYPE,
  hashtagName,
} from "./constants";
export {
  $createHashtagNode,
  $isHashtagNode,
  HashtagNode,
} from "./HashtagNode";
export { default as HashtagPlugin } from "./HashtagPlugin";
export { HASHTAG_TRANSFORMER } from "./hashtagTransformer";
