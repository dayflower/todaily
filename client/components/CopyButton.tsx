import { Copy } from "lucide-react";
import { copyMarkdown } from "../lib/copyMarkdown";
import { CopyIconButton } from "./CopyIconButton";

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
  return (
    <CopyIconButton
      getText={getMarkdown}
      writer={copyMarkdown}
      icon={Copy}
      label={label}
      className={className}
    />
  );
}
