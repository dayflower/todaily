import { ClipboardType } from "lucide-react";
import { CopyIconButton } from "./CopyIconButton";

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
  return (
    <CopyIconButton
      getText={getText}
      icon={ClipboardType}
      label={label}
      size={size}
      className={className}
      stopPropagation
    />
  );
}
