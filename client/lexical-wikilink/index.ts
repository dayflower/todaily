// Public API for the Todaily wikilink extension. Consumed by the
// MarkdownEditor adapter (client/components/MarkdownEditor.tsx), which plugs
// these into the vendored editor's generic extension seams.

export {
  parseWikiTarget,
  WIKILINK_ATTR,
  WIKILINK_NAME_ATTR,
  WIKILINK_NODE_TYPE,
  wikiLinkName,
} from "./constants";
export {
  $createWikiLinkNode,
  $isWikiLinkNode,
  WikiLinkNode,
} from "./WikiLinkNode";
export { default as WikiLinkPlugin } from "./WikiLinkPlugin";
export { WIKILINK_TRANSFORMER } from "./wikiLinkTransformer";
