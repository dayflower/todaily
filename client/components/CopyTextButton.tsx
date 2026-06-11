import { Check, ClipboardType } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The plain text to copy. Resolved lazily on click so it stays current. */
  getText: () => string;
  /** Accessible label / tooltip. */
  label?: string;
  /** Icon size in px (defaults to 16, matching CopyButton). */
  size?: number;
  /** Extra Tailwind classes merged onto the button. */
  className?: string;
}

// A small icon button that copies a plain-text string to the clipboard. Mirrors
// CopyButton's affordances (brief checkmark on success) but writes raw text only
// — used for short values like a Wiki page title rather than Markdown bodies.
// Uses a ClipboardType icon to set it apart from CopyButton's clipboard icon.
export function CopyTextButton({
  getText,
  label = "Copy title",
  size = 16,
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

  const onClick = async (e: React.MouseEvent) => {
    // Stop the click from bubbling to a row's open handler.
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(getText());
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
        {copied ? <Check size={size} /> : <ClipboardType size={size} />}
      </button>
    </Tooltip>
  );
}
