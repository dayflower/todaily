import { useEffect, useRef } from "react";

// Edge-detect a keyboard open signal: a monotonically bumped counter fires
// `onOpen` once per new value, so a key command (`s` / `v` on the cursor row)
// can open a menu without a click. `0`/undefined never opens; each new value
// re-opens. Shared by MenuPill and KebabMenu.
export function useSignalOpen(signal: number | undefined, onOpen: () => void) {
  const lastSignal = useRef(signal);
  useEffect(() => {
    if (signal !== lastSignal.current) {
      lastSignal.current = signal;
      if (signal && signal > 0) onOpen();
    }
  }, [signal, onOpen]);
}
