import { app } from "electron";

interface Options {
  /** Flush pending writes (the store + the debounced window state). Must handle
   * its own errors — the quit proceeds regardless. */
  flush: () => Promise<void>;
  /** The `will-quit` cleanup (global shortcuts, tray). Idempotent — it runs on
   * the graceful path AND as a fallback for quits that bypass it (e.g. the
   * single-instance-lock early quit). */
  cleanup: () => void;
}

// Graceful quit: flush any debounced write so the last edits reach disk, THEN
// terminate the process for real. `before-quit` runs synchronously and can't
// await us, so the first quit attempt is cancelled (preventDefault) while we
// flush. We then end the process with `app.exit(0)` rather than re-issuing
// `app.quit()`: a re-entrant `app.quit()` goes back through `before-quit` /
// `will-quit` and can be vetoed or stall there, leaving the window closed but
// the process alive (stranded in the Dock). `app.exit()` skips those events and
// unconditionally exits, so we run the `will-quit` cleanup ourselves first.
export function installGracefulQuit({ flush, cleanup }: Options): void {
  let isQuitting = false;

  async function gracefulQuit(): Promise<void> {
    if (isQuitting) return; // a quit is already in flight — don't flush twice
    isQuitting = true;
    await flush();
    // `app.exit()` bypasses `will-quit`, so do its cleanup here.
    cleanup();
    app.exit(0);
  }

  app.on("before-quit", (event) => {
    if (isQuitting) return; // cleanup is underway — let the exit proceed
    event.preventDefault();
    void gracefulQuit();
  });

  // Fallback cleanup for any quit path that reaches `will-quit` without going
  // through `gracefulQuit`. Idempotent with the cleanup in `gracefulQuit`.
  app.on("will-quit", () => cleanup());

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
