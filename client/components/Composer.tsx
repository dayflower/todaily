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

  // Default placeholder reflects which key sends, so the hint matches settings.
  const resolvedPlaceholder =
    placeholder ??
    `Write a note, or \`- [ ] a task\`…  (${
      enterToSend ? "Enter" : "Shift+Enter"
    } to send)`;

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-2">
      <div ref={wrapperRef}>
        <MarkdownEditor
          key={editorKey}
          value=""
          onChange={handleChange}
          onEnter={onEnter}
          onChangeDebounceMs={0}
          placeholder={resolvedPlaceholder}
          minHeight="2.5rem"
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
        {/* The ephemeral toggle only makes sense when plain Enter sends — it
            flips this draft to "Enter inserts a newline" for multi-line input.
            With the inverse assignment, Enter already inserts newlines, so it's
            hidden (an empty span keeps the Send button right-aligned). */}
        {enterToSend ? (
          <label className="flex cursor-pointer select-none items-center gap-1.5">
            <input
              type="checkbox"
              checked={invert}
              onChange={(e) => setInvert(e.target.checked)}
              className="size-3 cursor-pointer accent-primary-500"
            />
            Enter inserts a newline
          </label>
        ) : (
          <span />
        )}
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
