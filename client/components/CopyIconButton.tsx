import type { LucideIcon } from "lucide-react";
import { Check } from "lucide-react";
import { useCopyFeedback } from "../hooks/useCopyFeedback";
import { Tooltip } from "./Tooltip";

interface Props {
  /** Resolves the string to copy, lazily on click so it stays current. */
  getText: () => string;
  /** Clipboard writer — plain text by default, `copyMarkdown` for rich bodies. */
  writer?: (text: string) => Promise<void>;
  /** The idle icon (a checkmark replaces it briefly on success). */
  icon: LucideIcon;
  /** Accessible label / tooltip. */
  label: string;
  /** Stop the click from bubbling to a row's open handler. */
  stopPropagation?: boolean;
  /** Icon size in px (defaults to 16). */
  size?: number;
  /** Extra Tailwind classes merged onto the button. */
  className?: string;
}

// Shared icon-button shell for the copy affordances (brief checkmark on success
// via useCopyFeedback). CopyButton and CopyTextButton differ only in icon and
// clipboard writer, so both wrap this.
export function CopyIconButton({
  getText,
  writer,
  icon: Icon,
  label,
  stopPropagation = false,
  size = 16,
  className = "",
}: Props) {
  const { copied, copy } = useCopyFeedback(1500, writer);

  const onClick = async (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    await copy(getText());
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
        {copied ? <Check size={size} /> : <Icon size={size} />}
      </button>
    </Tooltip>
  );
}
