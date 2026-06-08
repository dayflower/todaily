import { CornerDownLeft } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { MarkdownEditor } from "./MarkdownEditor";

export interface ComposerHandle {
  /** Focus the editor (driven by the global quick-capture hotkey, SPEC §6.3). */
  focus: () => void;
}

interface Props {
  /** Send the current Markdown draft (the send-time parse runs in App, §5.10). */
  onSend: (markdown: string) => void;
  /** Editor placeholder. Defaults to the activity-log note/task prompt. */
  placeholder?: string;
}

// The Slack-style composer pinned at the bottom of the activity-log pane (SPEC
// §5.10). Enter sends, Shift+Enter inserts a newline; a toggle inverts that, and
// sending resets the toggle to off (ephemeral). The send-time note-vs-task parse
// lives in App — this component only collects Markdown and hands it over.
//
// Enter handling rides the vendored editor's `onEnter` hook (PLAN-ACTIVITY D1):
// it runs at CRITICAL priority, ahead of the list/markdown behaviors, so a plain
// Enter never splits the list when it should send. The editor emits Markdown with
// a 0ms debounce so the latest draft is in `draftRef` synchronously when Enter
// fires.
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { onSend, placeholder = "Write a note, or `- [ ] a task`…  (Enter to send)" },
  ref,
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Latest serialized Markdown (kept in a ref so `onEnter` reads it without a
  // stale closure). The editor is otherwise uncontrolled between sends.
  const draftRef = useRef("");
  // `true` while the draft has content — drives the Send button's enabled state.
  const [hasContent, setHasContent] = useState(false);
  // Invert Enter/Shift+Enter for this draft only; reset to off on send.
  const [invert, setInvert] = useState(false);
  // Bumped to remount the editor empty after a send (the established
  // remount-to-clear pattern, SPEC §5.5).
  const [editorKey, setEditorKey] = useState(0);

  const focusEditor = useCallback(() => {
    wrapperRef.current
      ?.querySelector<HTMLElement>('[contenteditable="true"]')
      ?.focus();
  }, []);

  useImperativeHandle(ref, () => ({ focus: focusEditor }), [focusEditor]);

  // After a send remounts the editor (clearing it), restore focus so the user
  // keeps typing — Enter shouldn't blur the composer. Skipped on first mount
  // (editorKey 0) so the composer doesn't grab focus on load.
  useEffect(() => {
    if (editorKey > 0) focusEditor();
  }, [editorKey, focusEditor]);

  const handleChange = useCallback((markdown: string) => {
    draftRef.current = markdown;
    setHasContent(markdown.trim() !== "");
  }, []);

  const send = useCallback(() => {
    const markdown = draftRef.current.trim();
    if (markdown === "") return;
    onSend(markdown);
    draftRef.current = "";
    setHasContent(false);
    setInvert(false);
    setEditorKey((k) => k + 1); // remount empty
  }, [onSend]);

  // Runs at CRITICAL priority inside the editor (PLAN-ACTIVITY D1). In normal
  // mode plain Enter sends and Shift+Enter inserts a newline; inverted mode
  // swaps them. Returning `true` consumes the event (no default newline).
  const onEnter = useCallback(
    (event: KeyboardEvent | null) => {
      const shift = event?.shiftKey ?? false;
      const shouldSend = invert ? shift : !shift;
      if (!shouldSend) return false; // let Lexical insert a newline
      event?.preventDefault();
      send();
      return true;
    },
    [invert, send],
  );

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-2">
      <div ref={wrapperRef}>
        <MarkdownEditor
          key={editorKey}
          value=""
          onChange={handleChange}
          onEnter={onEnter}
          onChangeDebounceMs={0}
          placeholder={placeholder}
          minHeight="2.5rem"
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
        <label className="flex cursor-pointer select-none items-center gap-1.5">
          <input
            type="checkbox"
            checked={invert}
            onChange={(e) => setInvert(e.target.checked)}
            className="size-3 cursor-pointer accent-primary-500"
          />
          Enter inserts a newline
        </label>
        <button
          type="button"
          onClick={send}
          disabled={!hasContent}
          className="flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-3 py-1 text-white hover:bg-primary-700 disabled:cursor-default disabled:bg-slate-300"
        >
          <CornerDownLeft size={14} /> Send
        </button>
      </div>
    </div>
  );
});
