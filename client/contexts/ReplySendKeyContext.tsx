import { createContext, useContext } from "react";
import type { ComposerKeyPair } from "../store/types";

// The resolved send/newline key pair for the inline ReplyComposer (comment
// threads + Timeline note threads, SPEC#timeline). App resolves it from settings
// (an explicit reply pair, or the composer's pair when "match the composer" — the
// default) and provides it here so the leaf ReplyComposer reads it without
// threading a prop through ThreadLine and the four host pages (the same
// drilling-avoidance rationale as PaneLayoutContext). The default value (no
// provider) matches the composer's own default: Enter sends, Shift+Enter newline.
const ReplySendKeyContext = createContext<ComposerKeyPair>({
  send: ["enter"],
  newline: ["shift"],
});

export const ReplySendKeyProvider = ReplySendKeyContext.Provider;

export function useReplySendKey(): ComposerKeyPair {
  return useContext(ReplySendKeyContext);
}
