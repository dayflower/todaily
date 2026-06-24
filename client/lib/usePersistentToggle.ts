import { useCallback, useState } from "react";

interface Options {
  /** Initial value when nothing is stored / reading fails. */
  defaultValue?: boolean;
  /**
   * How a stored string maps to `true`:
   * - `"true"` (default): only the literal `"true"` is truthy (default-false flags).
   * - `"not-false"`: anything other than `"false"` is truthy (default-true flags).
   */
  storedTruthy?: "true" | "not-false";
}

// A boolean view-preference backed by localStorage (the pattern shared by the
// Sub-pane collapse, system-message, and DailyTasks-visibility flags). Reads the
// initial value lazily, persists on every change (toggle OR imperative set), and
// swallows persistence failures (private mode / quota). `setValue` is exposed so
// callers that flip the flag imperatively (end-of-day, quick-capture, new
// dailyTask) persist through the same path instead of writing localStorage by hand.
export function usePersistentToggle(
  storageKey: string,
  { defaultValue = false, storedTruthy = "true" }: Options = {},
): readonly [boolean, () => void, (v: boolean) => void] {
  const [value, setValueState] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw == null) return defaultValue;
      return storedTruthy === "true" ? raw === "true" : raw !== "false";
    } catch {
      return defaultValue;
    }
  });

  const persist = useCallback(
    (next: boolean) => {
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
        // ignore persistence failures
      }
    },
    [storageKey],
  );

  const setValue = useCallback(
    (next: boolean) => {
      setValueState(next);
      persist(next);
    },
    [persist],
  );

  const toggle = useCallback(() => {
    setValueState((v) => {
      const next = !v;
      persist(next);
      return next;
    });
  }, [persist]);

  return [value, toggle, setValue] as const;
}
