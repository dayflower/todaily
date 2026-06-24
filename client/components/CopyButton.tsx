import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { copyMarkdown } from "../lib/copyMarkdown";
import { Tooltip } from "./Tooltip";

interface Props {
  /**
   * The Markdown source to copy. Resolved lazily on click so the latest edited
   * body is captured (the editors persist debounced, but the source string is
   * always current). Returning `null`/empty disables nothing — it still copies.
   */
  getMarkdown: () => string;
  /** Accessible label / tooltip. Defaults to a generic "Copy" hint. */
  label?: string;
  /** Extra Tailwind classes merged onto the button. */
  className?: string;
}

// A small icon button that copies Markdown to the clipboard as both rich text
// (HTML) and Markdown (plain text) via `copyMarkdown`. Shows a brief checkmark
// on success. Used on the Wiki / DailyTask / item bodies to lift their notes out
// into other apps (SPEC: copy notes as rich text / Markdown).
export function CopyButton({
  getMarkdown,
  label = "Copy as rich text / Markdown",
  className = "",
}: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear the pending "copied" reset if the button unmounts mid-flash.
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onClick = async () => {
    try {
      await copyMarkdown(getMarkdown());
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied — leave the icon unchanged.
    }
  };

  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={onClick}
        className={[
          "shrink-0 cursor-pointer rounded p-1 transition-colors",
          copied
            ? "text-emerald-600"
            : "text-slate-400 hover:bg-slate-100 hover:text-slate-600",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {copied ? <Check size={16} /> : <Copy size={16} />}
      </button>
    </Tooltip>
  );
}
