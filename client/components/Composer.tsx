import { ListMinus, ListTodo, SendHorizontal } from "lucide-react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { comboOf } from "../lib/composerKeys";
import type { ComposerKeyPair } from "../store/types";
import { MarkdownEditor } from "./MarkdownEditor";
import { Tooltip } from "./Tooltip";

export interface ComposerHandle {
  /** Focus the editor (driven by the global quick-capture hotkey, SPEC#storage). */
  focus: () => void;
}

interface Props {
  /** Send the current Markdown draft (the send-time parse runs in App, SPEC#timeline). */
  onSend: (markdown: string) => void;
  /**
   * Enable the TODO-capture toggle (Todo board only). When the toggle is on,
   * Enter creates TODO item(s) via `onAddTodo` instead of logging a note, and
   * the mode stays on across sends for rapid task entry. The on/off state is
   * session-only (not persisted). Defaults to off.
   */
  todoCapture?: boolean;
  /**
   * Create TODO item(s) from the draft (capture mode); App parses it and lands
   * the items on the current horizon. Required when `todoCapture` is set.
   */
  onAddTodo?: (markdown: string) => void;
  /** Editor placeholder. Defaults to the activity-log note/task prompt. */
  placeholder?: string;
  /**
   * The configured send + newline key assignment (settings, SPEC#timeline): the
   * `send` combo sends, any other Enter combo inserts a newline. Defaults to
   * Enter-sends / Shift+Enter-newline. The ephemeral "Enter inserts a newline"
   * toggle is only meaningful — and only shown — when `send` is plain Enter.
   */
  keys?: ComposerKeyPair;
  /**
   * Focus the editor on mount (in addition to the imperative `focus()` handle).
   * The Todo board passes this so switching to the Todo view lands the cursor in
   * the composer — the single capture surface — ready to type.
   */
  autoFocus?: boolean;
  /**
   * Keyboard exit: pressing ↑ while the caret is on the
   * editor's first line blurs the composer and calls this, so App can move the
   * cursor up to the activity log's last entry — making the composer feel like
   * the bottom of the timeline. Only fires at the top line, so multi-line / list
   * editing keeps ↑ for in-editor navigation.
   */
  onArrowUpAtTop?: () => void;
  /**
   * Fired when focus enters the composer (editor or its controls), by mouse or
   * keyboard. App uses this to make the composer the active keyboard region, so a
   * cursor pane's highlight clears once focus lands here.
   */
  onFocus?: () => void;
  /**
   * The `data-pane` name this composer reports to the keyboard hook (SPEC#layout).
   * Defaults to `composer` — the center-column capture surface. The right-column
   * comment composer passes `comments` so focusing it settles on the Comments
   * region, not the center composer.
   */
  dataPane?: string;
  /**
   * Whether this composer is the ⌘↩ "focus the composer" target (App queries
   * `data-shortcut-composer`). Defaults to true; the comment composer opts out so
   * the shortcut always lands on the center capture composer.
   */
  shortcutTarget?: boolean;
}

// Is the collapsed caret on the editor's first visual line? Used to decide
// whether ↑ should exit the composer upward. A collapsed range often has no
// client rects (an empty editor / empty paragraph), so fall back step by step:
// range client rects → bounding rect → the anchor element's rect → finally
// "assume the top" (a truly empty editor is one line). An active text selection
// never exits (it's an in-editor extend).
function caretAtFirstLine(root: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return true; // empty editor → at the top
  const range = sel.getRangeAt(0);
  if (!range.collapsed) return false; // an active selection → not a caret move

  let caretTop: number | null = null;
  let lineHeight = 20;
  const rects = range.getClientRects();
  if (rects.length > 0) {
    caretTop = rects[0].top;
    if (rects[0].height) lineHeight = rects[0].height;
  } else {
    const bound = range.getBoundingClientRect();
    if (bound.height > 0) {
      caretTop = bound.top;
      lineHeight = bound.height;
    } else {
      // Collapsed caret in an empty block — measure the anchor element instead.
      const node = sel.anchorNode;
      const el =
        node && node.nodeType === Node.ELEMENT_NODE
          ? (node as HTMLElement)
          : (node?.parentElement ?? null);
      if (el) caretTop = el.getBoundingClientRect().top;
    }
  }
  if (caretTop == null) return true; // unresolved → assume the first line
  return caretTop - root.getBoundingClientRect().top < lineHeight * 0.75;
}

// The Slack-style composer pinned at the bottom of the Timeline pane (SPEC
// SPEC#timeline). The send/newline keys come from settings (`keys`): the `send`
// combo sends, any other Enter combo inserts a newline (defaults to Enter-sends /
// Shift+Enter-newline). When the send key is plain Enter, an ephemeral per-draft
// toggle flips to "Enter inserts a newline" (the newline key sends) for multi-line
// input, and sending resets it to off. The send-time note-vs-task parse lives in
// App — this component only collects Markdown.
//
// Enter handling rides the vendored editor's `onEnter` hook:
// it runs at CRITICAL priority, ahead of the list/markdown behaviors, so the send
// combo never splits the list when it should send. The editor emits Markdown with
// a 0ms debounce so the latest draft is in `draftRef` synchronously when Enter
// fires.
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  {
    onSend,
    todoCapture = false,
    onAddTodo,
    placeholder,
    keys = { send: ["enter"], newline: ["shift"] },
    autoFocus = false,
    onArrowUpAtTop,
    onFocus,
    dataPane = "composer",
    shortcutTarget = true,
  },
  ref,
) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  // Latest `onArrowUpAtTop` read through a ref so the memoized `onArrowUp`
  // command handler below stays stable as App re-renders.
  const arrowUpRef = useRef(onArrowUpAtTop);
  arrowUpRef.current = onArrowUpAtTop;
  // Latest serialized Markdown (kept in a ref so `onEnter` reads it without a
  // stale closure). The editor is otherwise uncontrolled between sends.
  const draftRef = useRef("");
  // `true` while the draft has content — drives the Send button's enabled state.
  const [hasContent, setHasContent] = useState(false);
  // Ephemeral "Enter inserts a newline" toggle for this draft only (only offered
  // when the send key is plain Enter); reset to off on send.
  const [invert, setInvert] = useState(false);
  // TODO-capture mode (Todo board only): each Enter creates a task via
  // `onAddTodo` instead of logging a note. Session-only and persists across
  // sends (the point is rapid entry); only meaningful when `todoCapture` is set.
  const [todoMode, setTodoMode] = useState(false);
  const captureOn = todoCapture && todoMode;
  // The send set offers the ephemeral toggle only when it includes plain Enter.
  const sendKeyIsEnter = keys.send.includes("enter");
  // The effective send set: in capture mode plain Enter always adds a task;
  // otherwise the configured send set, swapped with the newline set while the
  // ephemeral "Enter inserts a newline" toggle is on (only reachable when the
  // send set includes Enter, so this makes Enter a newline and the former newline
  // keys the senders).
  const effectiveSendKeys = captureOn
    ? ["enter" as const]
    : invert && sendKeyIsEnter
      ? keys.newline
      : keys.send;
  // Bumped to remount the editor empty after a send (the established
  // remount-to-clear pattern, SPEC#layout).
  const [editorKey, setEditorKey] = useState(0);

  const focusEditor = useCallback(() => {
    wrapperRef.current
      ?.querySelector<HTMLElement>('[contenteditable="true"]')
      ?.focus();
  }, []);

  useImperativeHandle(ref, () => ({ focus: focusEditor }), [focusEditor]);

  // Focus on mount when asked (e.g. switching to the Todo view, where the
  // composer is the capture surface). Mount-only — the post-send refocus below
  // handles the remount case, and a stable dep would re-fire on every keystroke.
  // biome-ignore lint/correctness/useExhaustiveDependencies: focus once on mount
  useEffect(() => {
    if (autoFocus) focusEditor();
  }, []);

  // After a send remounts the editor (clearing it), restore focus so the user
  // keeps typing — Enter shouldn't blur the composer. Skipped on first mount
  // (editorKey 0) so the composer doesn't grab focus on load.
  useEffect(() => {
    if (editorKey > 0) focusEditor();
  }, [editorKey, focusEditor]);

  // ↑ at the first line exits the composer upward.
  // Wired through the vendored editor's `onArrowUp` command hook (the same
  // reliable path as `onEnter`), so it runs before Lexical's caret movement.
  // Returning true consumes ArrowUp; the blur + jump is deferred to a microtask
  // so it doesn't run mid-command, landing focus on the body for the timeline.
  const onArrowUp = useCallback((event: KeyboardEvent | null): boolean => {
    const exit = arrowUpRef.current;
    if (!exit) return false;
    // Leave modified ArrowUp (⌘↑ / ⌥↑ / Shift+↑) to Lexical / the OS.
    if (
      event &&
      (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
    )
      return false;
    const root = wrapperRef.current?.querySelector<HTMLElement>(
      '[contenteditable="true"]',
    );
    if (!root || !caretAtFirstLine(root)) return false;
    event?.preventDefault();
    queueMicrotask(() => {
      root.blur();
      exit();
    });
    return true;
  }, []);

  const handleChange = useCallback((markdown: string) => {
    draftRef.current = markdown;
    setHasContent(markdown.trim() !== "");
  }, []);

  const send = useCallback(() => {
    const markdown = draftRef.current.trim();
    if (markdown === "") return;
    // Capture mode routes to task creation; `todoMode` is deliberately left on
    // so the next line keeps adding tasks.
    if (captureOn) onAddTodo?.(markdown);
    else onSend(markdown);
    draftRef.current = "";
    setHasContent(false);
    setInvert(false);
    setEditorKey((k) => k + 1); // remount empty
  }, [captureOn, onAddTodo, onSend]);

  // Runs at CRITICAL priority inside the editor. Any configured send combo sends;
  // every other Enter combo falls through so Lexical inserts a newline.
  // Returning `true` consumes the event (no default newline). `effectiveSendKeys`
  // is a fresh array each render, so key the memo off its joined identity.
  const sendKeysId = effectiveSendKeys.join(",");
  const onEnter = useCallback(
    (event: KeyboardEvent | null) => {
      const sendKeys = sendKeysId.split(",");
      if (!sendKeys.includes(comboOf(event))) return false; // → newline
      event?.preventDefault();
      send();
      return true;
    },
    [sendKeysId, send],
  );

  const resolvedPlaceholder = captureOn
    ? "Add a task… (Enter adds, Shift+Enter for a newline)"
    : (placeholder ?? "Write a note, or `- [ ] a task`…");

  return (
    // `data-shortcut-composer` marks this as the focus target for the
    // "focus the composer" shortcut (⌘↩); App queries it to land the cursor in
    // whichever composer (activity / comment) the current view mounts.
    <div
      data-shortcut-composer={shortcutTarget ? "" : undefined}
      data-pane={dataPane}
      // Report focus entering the composer subtree (editor or its controls), by
      // mouse or keyboard, so App can leave the active cursor pane (the ring clears).
      onFocusCapture={onFocus}
      className="border-t border-slate-200 bg-white px-2 py-1.5"
    >
      {/* Slack-style input box: text area + bottom icon buttons in one border */}
      <div className="rounded-lg border border-slate-200 focus-within:border-primary-300">
        <div ref={wrapperRef} className="px-3 pt-2 pb-1">
          <MarkdownEditor
            key={editorKey}
            value=""
            onChange={handleChange}
            onEnter={onEnter}
            onArrowUp={onArrowUp}
            onChangeDebounceMs={0}
            placeholder={resolvedPlaceholder}
            minHeight="1.5rem"
            maxHeight="7.5rem"
            bordered={false}
            // Match the Activity log entry font size (ThreadLine EntryRow) so
            // composing and reading share one type scale.
            textClassName="text-base text-slate-700"
          />
        </div>
        <div className="flex items-center justify-between px-2 pb-1.5">
          {/* Left: bottom icon toggles. The ephemeral Enter-inserts-newline toggle
              is leftmost (shown whenever plain Enter sends a note); the TODO-capture
              toggle (Todo board only) follows. In capture mode the Enter toggle is
              disabled but keeps its slot, so the TODO toggle never shifts. Each icon
              highlights when active. */}
          <div className="flex items-center gap-1">
            {sendKeyIsEnter && (
              <Tooltip
                label={
                  captureOn
                    ? "Enter adds a task while TODO capture is on"
                    : invert
                      ? "Enter inserts a newline — click to turn off"
                      : "Enter sends — click to make Enter insert a newline"
                }
              >
                <button
                  type="button"
                  onClick={() => setInvert((v) => !v)}
                  disabled={captureOn}
                  className={`rounded p-1 transition-colors ${
                    captureOn
                      ? "cursor-default text-slate-200"
                      : invert
                        ? "cursor-pointer bg-slate-100 text-slate-700"
                        : "cursor-pointer text-slate-400 hover:text-slate-600"
                  }`}
                >
                  <ListMinus size={15} />
                </button>
              </Tooltip>
            )}
            {todoCapture && (
              <Tooltip
                label={
                  captureOn
                    ? "Adding tasks — Enter creates a TODO. Click to switch back to notes"
                    : "Switch to TODO capture — Enter creates a task on the current horizon"
                }
              >
                <button
                  type="button"
                  onClick={() => setTodoMode((v) => !v)}
                  className={`cursor-pointer rounded p-1 transition-colors ${
                    captureOn
                      ? "bg-primary-100 text-primary-700"
                      : "text-slate-400 hover:text-slate-600"
                  }`}
                >
                  <ListTodo size={15} />
                </button>
              </Tooltip>
            )}
          </div>
          {/* Right: Send */}
          <Tooltip label={captureOn ? "Add task" : "Send"}>
            <button
              type="button"
              onClick={send}
              disabled={!hasContent}
              className="cursor-pointer rounded p-1 text-primary-600 transition-colors hover:text-primary-700 disabled:cursor-default disabled:text-slate-300"
            >
              <SendHorizontal size={15} />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  );
});
