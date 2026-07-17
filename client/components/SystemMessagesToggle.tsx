import { Captions, CaptionsOff } from "lucide-react";
import { Tooltip } from "./Tooltip";

// The sub-pane header's system-message visibility toggle — hides/shows the
// read-only milestone lines so the thread can read as pure comments / notes
// (SPEC#timeline). Shared by the Timeline and Comments pane headers; callers gate
// its mounting (hidden while the pane is collapsed).
export function SystemMessagesToggle({
  show,
  onToggle,
}: {
  show: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip label={show ? "Hide system messages" : "Show system messages"}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={!show}
        className="-my-1 flex cursor-pointer items-center rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
      >
        {show ? <Captions size={14} /> : <CaptionsOff size={14} />}
      </button>
    </Tooltip>
  );
}
