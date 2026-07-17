import { type BrowserWindow, screen } from "electron";
import type { SettingsStore } from "../../../backend/settings";
import type { AppSettings } from "../../../client/store/types";

type WindowBounds = NonNullable<AppSettings["windowBounds"]>;

// Largest size we open at on a roomy display. Clamped down to the work area so
// the window never opens bigger than a small laptop screen (the only place a
// fixed default actually hurts).
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 860;

// Default bounds for first run (no saved state): a size that fits the primary
// display's work area, with no x/y so Electron centers the window.
function defaultBounds(): WindowBounds {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return {
    width: Math.min(DEFAULT_WIDTH, width),
    height: Math.min(DEFAULT_HEIGHT, height),
  };
}

// Adapt saved bounds to the current display layout: clamp the size to the work
// area of the display nearest the saved position, then either nudge the position
// back on-screen or drop it (centering) if the window would open off any display
// — e.g. an external monitor was unplugged since the bounds were saved.
function reconcileBounds(saved: WindowBounds): WindowBounds {
  const display =
    saved.x != null && saved.y != null
      ? screen.getDisplayNearestPoint({ x: saved.x, y: saved.y })
      : screen.getPrimaryDisplay();
  const area = display.workArea;
  const width = Math.min(saved.width, area.width);
  const height = Math.min(saved.height, area.height);
  const { x, y } = saved;
  const offScreen =
    x == null ||
    y == null ||
    x + width <= area.x ||
    x >= area.x + area.width ||
    y + height <= area.y ||
    y >= area.y + area.height;
  if (offScreen) return { width, height };
  return {
    x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
    width,
    height,
  };
}

// Window-state persistence: remembers the window's size/position (and the
// maximized flag) in `settings.json` and restores them on the next launch. The
// last-known state is cached in the instance because `createWindow` runs
// synchronously from several entry points (boot, tray, dock activate) and can't
// await a load: `hydrate` seeds the cache from settings at boot, the bounds
// listeners installed by `track` keep it current, and the debounced writer
// flushes it back to disk (`flush` forces the write on quit).
export class WindowStateKeeper {
  private settings: SettingsStore | null = null;
  private bounds: WindowBounds | null = null;
  private maximized = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  // Hydrate the cached window state so the first `createWindow` can restore the
  // user's last size/position synchronously.
  hydrate(settings: SettingsStore, loaded: AppSettings): void {
    this.settings = settings;
    this.bounds = loaded.windowBounds ?? null;
    this.maximized = loaded.windowMaximized ?? false;
  }

  // The bounds a new window should open with: the saved state reconciled to the
  // current display layout, or the first-run default.
  initialBounds(): WindowBounds {
    return this.bounds ? reconcileBounds(this.bounds) : defaultBounds();
  }

  // Whether the new window should open maximized (the last persisted state).
  get shouldMaximize(): boolean {
    return this.maximized;
  }

  // Track size/position so the next launch restores it. `resized`/`moved` fire
  // once when the user finishes the gesture (unlike the streaming `resize`/`move`
  // events), and the maximize pair keeps the flag current.
  track(win: BrowserWindow): void {
    const onBoundsChange = () => this.persist(win);
    win.on("resized", onBoundsChange);
    win.on("moved", onBoundsChange);
    win.on("maximize", onBoundsChange);
    win.on("unmaximize", onBoundsChange);
  }

  // Capture the window's current size/position and persist it (debounced). Uses
  // `getNormalBounds` so a maximized window still records its restored size,
  // letting a later un-maximize land somewhere sensible. The maximized flag is
  // stored alongside so the next launch can re-maximize.
  private persist(win: BrowserWindow): void {
    if (!this.settings || win.isDestroyed()) return;
    this.bounds = win.getNormalBounds();
    this.maximized = win.isMaximized();
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.settings?.update({
        windowBounds: this.bounds ?? undefined,
        windowMaximized: this.maximized,
      });
    }, 300);
  }

  // Flush any debounced window-state write so a resize/move right before quit
  // still reaches disk. Errors are logged, never thrown (quit must proceed).
  async flush(): Promise<void> {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    if (this.settings && this.bounds) {
      try {
        await this.settings.update({
          windowBounds: this.bounds,
          windowMaximized: this.maximized,
        });
      } catch (err) {
        console.error("[todaily] window-state flush on quit failed", err);
      }
    }
  }
}
