import { formatDate, formatTime } from "../lib/visuals";

// Fixed-width time gutter (full date on hover) shared by the comment / reply lines
// and the Timeline pane's log / reply bubbles. Renders blank (but keeps its width)
// when `show` is false, so consecutive same-minute lines align without repeating
// the timestamp.
export function TimeGutter({
  at,
  show,
  className = "",
}: {
  at: string;
  show: boolean;
  className?: string;
}) {
  return (
    <time
      className={`w-10 shrink-0 text-right text-xs text-slate-400 tabular-nums ${className}`}
      title={formatDate(at)}
    >
      {show ? formatTime(at) : ""}
    </time>
  );
}
