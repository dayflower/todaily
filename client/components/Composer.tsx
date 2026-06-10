import { ListMinus, SendHorizontal } from "lucide-react";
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
  /**
   * The configured send/newline key assignment (settings, SPEC §5.10): `true`
   * (default) = plain Enter sends and Shift+Enter inserts a newline; `false` =
   * the inverse (Enter newline, Shift+Enter sends). The ephemeral "Enter inserts
   * a newline" toggle is only meaningful — and only shown — when this is `true`.
   */
  enterToSend?: boolean;
}

// The Slack-style composer pinned at the bottom of the activity-log pane (SPEC
// §5.10). The base send/newline assignment comes from settings (`enterToSend`):
// Enter sends + Shift+Enter newline by default, or the inverse. When Enter sends,
// an ephemeral per-draft toggle flips to "Enter inserts a newline" (Shift+Enter
// sends) for multi-line input, and sending resets it to off. The send-time
// note-vs-task parse lives in App — this component only collects Markdown.
//
// Enter handling rides the vendored editor's `onEnter` hook (PLAN-ACTIVITY D1):
// it runs at CRITICAL priority, ahead of the list/markdown behaviors, so a plain
// Enter never splits the list when it should send. The editor emits Markdown with
// a 0ms debounce so the latest draft is in `draftRef` synchronously when Enter
// fires.
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { onSend, placeholder, enterToSend = true },
  ref,
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Latest serialized Markdown (kept in a ref so `onEnter` reads it without a
  // stale closure). The editor is otherwise uncontrolled between sends.
  const draftRef = useRef("");
  // `true` while the draft has content — drives the Send button's enabled state.
  const [hasContent, setHasContent] = useState(false);
  // Ephemeral "Enter inserts a newline" toggle for this draft only (only used
  // when `enterToSend`); reset to off on send.
  const [invert, setInvert] = useState(false);
  // Does a plain (unshifted) Enter send? The base assignment from settings,
  // flipped by the ephemeral toggle. When `enterToSend` is off the toggle is
  // hidden, so this stays false (plain Enter inserts a newline, Shift+Enter sends).
  const plainEnterSends = enterToSend && !invert;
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

  // Runs at CRITICAL priority inside the editor (PLAN-ACTIVITY D1). The send key
  // is the one that does NOT match `plainEnterSends`'s "plain Enter" expectation:
  // when plain Enter sends, Shift+Enter inserts a newline, and vice versa.
  // Returning `true` consumes the event (no default newline).
  const onEnter = useCallback(
    (event: KeyboardEvent | null) => {
      const shift = event?.shiftKey ?? false;
      const shouldSend = shift ? !plainEnterSends : plainEnterSends;
      if (!shouldSend) return false; // let Lexical insert a newline
      event?.preventDefault();
      send();
      return true;
    },
    [plainEnterSends, send],
  );

  const resolvedPlaceholder =
    placeholder ?? "Write a note, or `- [ ] a task`…";

  return (
    <div className="border-t border-slate-200 bg-white px-2 py-1.5">
      {/* Slack-style input box: text area + bottom icon buttons in one border */}
      <div className="rounded-lg border border-slate-200 focus-within:border-primary-300">
        <div ref={wrapperRef} className="px-3 pt-2 pb-1">
          <MarkdownEditor
            key={editorKey}
            value=""
            onChange={handleChange}
            onEnter={onEnter}
            onChangeDebounceMs={0}
            placeholder={resolvedPlaceholder}
            minHeight="1.5rem"
            maxHeight="7.5rem"
            bordered={false}
          />
        </div>
        <div className="flex items-center justify-between px-2 pb-1.5">
          {/* Left: ephemeral Enter-inserts-newline toggle (only when plain Enter
              sends). Icon is highlighted when the flip is active. */}
          {enterToSend ? (
            <button
              type="button"
              onClick={() => setInvert((v) => !v)}
              title={
                invert
                  ? "Enter inserts a newline — click to turn off"
                  : "Enter sends — click to make Enter insert a newline"
              }
              className={`cursor-pointer rounded p-1 transition-colors ${
                invert
                  ? "bg-slate-100 text-slate-700"
                  : "text-slate-400 hover:text-slate-600"
              }`}
            >
              <ListMinus size={15} />
            </button>
          ) : (
            <span />
          )}
          {/* Right: Send */}
          <button
            type="button"
            onClick={send}
            disabled={!hasContent}
            title="Send"
            className="cursor-pointer rounded p-1 text-primary-600 transition-colors hover:text-primary-700 disabled:cursor-default disabled:text-slate-300"
          >
            <SendHorizontal size={15} />
          </button>
        </div>
      </div>
    </div>
  );
});
