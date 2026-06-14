import { useEffect, useRef, useState } from "react";

export interface CopyFeedback {
  /** True for `ms` after a successful copy — drives the brief checkmark flash. */
  copied: boolean;
  /** Write `text` to the clipboard and flash `copied`. Silent on denial/failure. */
  copy: (text: string) => Promise<void>;
}

// The shared "copy to clipboard + brief checkmark" affordance used by the copy
// buttons on notes / comments / replies and the standalone CopyTextButton. Keeps
// the flash timer in a ref and clears it on unmount so a copy just before the
// button disappears never sets state on an unmounted component.
export function useCopyFeedback(ms = 1500): CopyFeedback {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), ms);
    } catch {
      // Clipboard denied/unavailable — leave the icon unchanged.
    }
  };

  return { copied, copy };
}
