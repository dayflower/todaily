import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useEffect } from "react";

// While an IME composition is active, swallow Tab keydowns so the browser's
// default focus navigation does not fire. Lexical's `onKeyDown` returns early
// during composition (`editor.isComposing()`), so it never dispatches
// `KEY_TAB_COMMAND` nor calls `preventDefault` — leaving the raw Tab to move
// focus out of the editor mid-conversion (e.g. picking a Japanese IME candidate
// with Tab yanks focus to the next element). We catch it on the root element in
// the capture phase and `preventDefault`, so the IME keeps Tab for candidate
// selection while the caret stays put.
function onCompositionTab(event: KeyboardEvent): void {
  if (event.key === "Tab" && event.isComposing) {
    event.preventDefault();
  }
}

export default function ImeTabGuardPlugin(): null {
  const [editor] = useLexicalComposerContext();

  useEffect(
    () =>
      editor.registerRootListener((rootElement, prevRootElement) => {
        prevRootElement?.removeEventListener("keydown", onCompositionTab, true);
        rootElement?.addEventListener("keydown", onCompositionTab, true);
      }),
    [editor],
  );

  return null;
}
