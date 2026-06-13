import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { COMMAND_PRIORITY_CRITICAL, KEY_ARROW_UP_COMMAND } from "lexical";
import { useEffect } from "react";

interface Props {
  /**
   * Called on every ArrowUp keypress *before* the default caret movement.
   * Return `true` to consume the event (Lexical stops dispatching and the caret
   * does not move); return `false` to let Lexical handle ArrowUp normally. Used
   * by Todaily's activity-log composer to exit upward to the timeline when the
   * caret is on the first line. The callback should be stable (memoized) so the
   * command registration isn't torn down each render.
   */
  onArrowUp: (event: KeyboardEvent | null) => boolean;
}

// Host hook for intercepting ArrowUp (mirrors EnterKeyPlugin). Registered at
// CRITICAL priority so it pre-empts the built-in arrow / list handlers.
export default function ArrowUpKeyPlugin({ onArrowUp }: Props): null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    return editor.registerCommand(
      KEY_ARROW_UP_COMMAND,
      (event) => onArrowUp(event),
      COMMAND_PRIORITY_CRITICAL,
    );
  }, [editor, onArrowUp]);

  return null;
}
