// Global hotkey quick-capture (PLAN-ELECTRON Phase 6, SPEC §6.3).
//
// Registers a system-wide accelerator. On press the caller brings the window
// forward and tells the renderer to focus its quick-capture input (the
// `todaily:focus-capture` send channel). This module stays thin — it owns the
// accelerator and the OS registration only; the window/IPC side is the caller's
// `onCapture` callback, so the integration imports no window state.

import { globalShortcut, systemPreferences } from "electron";

// The quick-capture accelerator. `Alt+L` maps to ⌥L on macOS (the Option key)
// and Alt+L elsewhere.
export const QUICK_CAPTURE_ACCELERATOR = "Alt+L";

// Register the quick-capture hotkey. Returns whether the OS accepted it — a
// global accelerator can be refused if another running app already owns it.
// Caller releases it via `unregisterShortcuts()` on quit.
export function registerQuickCapture(
  onCapture: () => void,
  accelerator: string = QUICK_CAPTURE_ACCELERATOR,
): boolean {
  // macOS routes global hotkeys through the accessibility / input-monitoring
  // permission. Registration still "succeeds" without it but the callback never
  // fires, so surface a hint rather than failing silently (PLAN-ELECTRON.ja §8).
  if (
    process.platform === "darwin" &&
    !systemPreferences.isTrustedAccessibilityClient(false)
  ) {
    console.warn(
      "[todaily] accessibility permission not granted — the global hotkey may not fire. Grant it in System Settings → Privacy & Security → Accessibility.",
    );
  }

  if (globalShortcut.isRegistered(accelerator)) return true;
  const ok = globalShortcut.register(accelerator, onCapture);
  if (!ok) {
    console.warn(
      `[todaily] could not register global hotkey ${accelerator} (already taken?)`,
    );
  }
  return ok;
}

// Release every global accelerator this process registered. Call on `will-quit`
// so the hotkey doesn't linger after the app exits.
export function unregisterShortcuts(): void {
  globalShortcut.unregisterAll();
}
