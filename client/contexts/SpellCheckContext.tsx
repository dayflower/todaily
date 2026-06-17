import { createContext, useContext } from "react";

// Whether browser spellcheck is enabled on the app's editable surfaces (the
// Markdown editor and every plain text input / textarea). App provides it from
// settings (`spellCheck`, default off) so each leaf input reads it via
// `useSpellCheck()` without threading a prop through every host (the same
// drilling-avoidance rationale as ReplySendKeyContext / PaneLayoutContext). The
// default value (no provider) is `false`, matching the long-standing behavior.
const SpellCheckContext = createContext<boolean>(false);

export const SpellCheckProvider = SpellCheckContext.Provider;

export function useSpellCheck(): boolean {
  return useContext(SpellCheckContext);
}
