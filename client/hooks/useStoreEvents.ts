import { useEffect, useState } from "react";
import { store } from "../store";
import type { HistoryState } from "../store/types";

interface Params {
  /** The facade's full-dataset re-sync (never rejects — it toasts internally). */
  refresh: () => Promise<void>;
  /** Global quick-capture handler, subscribed to alongside the store. */
  focusCapture: () => void;
  /** App-menu "Settings…" handler, subscribed to alongside the store. */
  openSettings: () => void;
}

// The store-event side of the data layer: the initial load (owning the
// `loading` spinner flag), the store-changed re-sync subscription, and the
// main-process push channels (quick-capture, Settings…, history state).
export function useStoreEvents({
  refresh,
  focusCapture,
  openSettings,
}: Params) {
  const [loading, setLoading] = useState(true);
  // Browser-history back / forward availability, pushed from the Electron main
  // process on every navigation (SPEC#layout). `{ false, false }` outside Electron
  // (no main to push) — the ‹ / › chevrons render disabled there.
  const [historyNav, setHistoryNav] = useState<HistoryState>({
    canGoBack: false,
    canGoForward: false,
  });

  // Load everything from the store on mount (SPEC#storage), and subscribe to
  // main-initiated changes (end-of-day, restore, future import) so the board
  // re-syncs when main mutates the data itself (SPEC#storage / SPEC#storage), plus the global
  // quick-capture hotkey. With the in-memory store these subscriptions are
  // no-ops; with IpcStore they listen on store-changed / focus-capture.
  useEffect(() => {
    // `refresh` never rejects (it toasts + logs internally), so `finally` just
    // clears the initial spinner.
    void refresh().finally(() => setLoading(false));
    const unsubscribe = store.subscribe(() => {
      void refresh();
    });
    const unsubscribeCapture = store.onFocusCapture(focusCapture);
    const unsubscribeSettings = store.onOpenSettings(openSettings);
    const unsubscribeHistory = store.onHistoryState(setHistoryNav);
    return () => {
      unsubscribe();
      unsubscribeCapture();
      unsubscribeSettings();
      unsubscribeHistory();
    };
  }, [refresh, focusCapture, openSettings]);

  return {
    loading,
    canGoBack: historyNav.canGoBack,
    canGoForward: historyNav.canGoForward,
  };
}
