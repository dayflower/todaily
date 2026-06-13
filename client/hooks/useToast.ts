import { useCallback, useRef, useState } from "react";

export interface Toast {
  text: string;
  tone: "info" | "error";
}

export interface ToastApi {
  toast: Toast | null;
  /** Show a transient notification (auto-clears after 4s). */
  notify: (text: string, tone?: "info" | "error") => void;
}

// The single transient-notification surface (write-failure rollback, end-of-day
// result). Auto-clears after 4s. `notify` keeps a stable identity so the ~25
// mutators that list it as a dependency — and the mount effect that re-subscribes
// the store — never churn.
export function useToast(): ToastApi {
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback(
    (text: string, tone: "info" | "error" = "info") => {
      setToast({ text, tone });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(null), 4000);
    },
    [],
  );

  return { toast, notify };
}
