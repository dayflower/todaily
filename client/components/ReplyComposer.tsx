import { useRef, useState } from "react";
import { useReplySendKey } from "../contexts/ReplySendKeyContext";
import { comboOf, composerKeyLabel } from "../lib/composerKeys";
import { isMac } from "../lib/platform";
import { MarkdownEditor } from "./MarkdownEditor";

// The inline editor for a new reply, pinned under a thread — chat-style, no
// buttons. The send/newline keys come from settings (the reply pair, which
// matches the composer by default — read via ReplySendKeyContext, SPEC#timeline):
// the send key keeps the thread open (the editor remounts empty for the next
// reply) while any other Enter combo inserts a newline so a reply can hold
// multi-line prose / Markdown lists. Escape exits; losing focus (clicking away)
// also exits. Auto-focused on open; each send bumps `editorKey` to remount empty,
// and the new editor's AutoFocus refocuses it — the transient blur during that
// remount is filtered out by the `contains` check below. Shared by the comment
// thread (CommentLine) and the Timeline pane's note threads (LogBubble).
export function ReplyComposer({
  onSend,
  onExit,
}: {
  onSend: (body: string) => void;
  onExit: () => void;
}) {
  const draftRef = useRef("");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [editorKey, setEditorKey] = useState(0);
  // The resolved reply send/newline pair (matches the composer by default).
  const keys = useReplySendKey();

  const send = () => {
    const body = draftRef.current.trim();
    if (body === "") return; // empty Enter: nothing to send, stay open
    onSend(body);
    draftRef.current = "";
    setEditorKey((k) => k + 1); // remount empty for the next reply
  };

  return (
    <div
      ref={wrapperRef}
      className="px-2 py-1"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onExit();
        }
      }}
      onBlur={() => {
        // Exit when focus leaves the composer for good — but not on the brief
        // blur while a send remounts the editor (AutoFocus lands back inside).
        setTimeout(() => {
          const el = wrapperRef.current;
          if (el && !el.contains(document.activeElement)) onExit();
        }, 0);
      }}
    >
      <MarkdownEditor
        key={editorKey}
        value=""
        onChange={(md) => {
          draftRef.current = md;
        }}
        onEnter={(event) => {
          // Any configured send combo sends; any other Enter combo inserts a
          // newline (so a reply can hold multi-line prose / a `- ` list).
          // Mirrors Composer.
          if (!keys.send.includes(comboOf(event))) return false;
          event?.preventDefault();
          send();
          return true;
        }}
        onChangeDebounceMs={0}
        autoFocus
        placeholder={`Reply…  (${keys.send.map((k) => composerKeyLabel(k, isMac)).join(" / ")} to send, Esc to close)`}
        minHeight="2rem"
        textClassName="text-base text-slate-700"
      />
    </div>
  );
}
