import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { COMMAND_PRIORITY_CRITICAL, KEY_ENTER_COMMAND } from "lexical";
import { useEffect } from "react";

interface Props {
  /**
   * Called on every Enter keypress *before* the list / markdown behaviors
   * (registered at COMMAND_PRIORITY_HIGH) get to it. Return `true` to consume
   * the event — Lexical stops dispatching and the default newline / list split
   * is suppressed; return `false` to let Lexical handle Enter normally. Inspect
   * `event.shiftKey` to distinguish Shift+Enter. The callback should be stable
   * (memoized) so the command registration isn't torn down each render.
   */
  onEnter: (event: KeyboardEvent | null) => boolean;
}

// Host hook for intercepting Enter (Todaily's activity-log composer turns plain
// Enter into "send", PLAN-ACTIVITY D1). Registered at CRITICAL priority so it
// pre-empts ListBehaviorPlugin's HIGH-priority Enter handler.
export default function EnterKeyPlugin({ onEnter }: Props): null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      KEY_ENTER_COMMAND,
      (event) => onEnter(event),
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, onEnter]);

  return null;
}
