import { join } from "node:path";
import { app, BrowserWindow, screen, shell, type Tray } from "electron";
import { SettingsStore } from "../../backend/settings";
import { FsBlobs } from "../../backend/store/blobs";
import { FileStore } from "../../backend/store/fileStore";
import { TodoService } from "../../backend/store/service";
import { Vault } from "../../backend/store/vault";
import { resolveSplit } from "../../client/lib/splitGranularity";
import type { AppSettings } from "../../client/store/types";
// Generated from icons/app.png by `npm run gen:icons`. `?asset&asarUnpack`
// resolves to an on-disk path in both dev and the packaged app (kept outside the
// asar so nativeImage / dock.setIcon can read it).
import appIcon from "../../resources/icon.png?asset&asarUnpack";
import { installAppMenu } from "./integrations/menu";
import {
  registerQuickCapture,
  unregisterShortcuts,
} from "./integrations/shortcuts";
import { createTray } from "./integrations/tray";
import { registerIpc } from "./ipc";

// Electron shell. Creates one BrowserWindow and loads the renderer — the Vite
// dev server in development, the built index.html otherwise.
//
// The renderer talks to the authoritative, persisted TodoService over IPC. `registerIpc` wires `ipcMain.handle` channels (SPEC#storage)
// that delegate to the service; the preload bridge exposes them as
// `window.todaily`, which the renderer's IpcStore consumes.
//
// Phase 6: OS integration — a single-instance lock (a second launch focuses the
// running window), a tray icon that re-surfaces / hides the window, and a global
// quick-capture hotkey that brings the app forward and focuses the renderer's
// quick-capture input (`todaily:focus-capture`).
//
// Security baseline (SPEC#storage, cross-cutting SPEC#non-goals): contextIsolation on,
// nodeIntegration off, sandbox on. The preload is the only renderer↔main seam.

// The persisted store, initialized on app ready (see whenReady). `registerIpc`
// binds the invoke channels to this.
let service: TodoService | null = null;
// The single window, tracked so the tray, the global hotkey, and a second-launch
// can re-surface it. Cleared on close (createWindow re-creates on demand).
let mainWindow: BrowserWindow | null = null;
// Held to keep the tray from being garbage-collected.
let tray: Tray | null = null;

// Window-state persistence. The settings store and the last-known window state
// are cached at module scope because `createWindow` runs synchronously from
// several entry points (boot, tray, dock activate) and can't await a load. The
// state is hydrated from `settings.json` at boot (whenReady) and kept current by
// the bounds listeners below; the debounced writer flushes it back to disk.
let settingsStore: SettingsStore | null = null;
let savedBounds: WindowBounds | null = null;
let savedMaximized = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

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

// Capture the window's current size/position and persist it (debounced). Uses
// `getNormalBounds` so a maximized window still records its restored size,
// letting a later un-maximize land somewhere sensible. The maximized flag is
// stored alongside so the next launch can re-maximize.
function persistWindowState(win: BrowserWindow): void {
  if (!settingsStore || win.isDestroyed()) return;
  savedBounds = win.getNormalBounds();
  savedMaximized = win.isMaximized();
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void settingsStore?.update({
      windowBounds: savedBounds ?? undefined,
      windowMaximized: savedMaximized,
    });
  }, 300);
}

// Content-Security-Policy for the renderer (defense-in-depth). The renderer only
// ever loads its own bundled assets and talks to main over the preload bridge
// (no network), so production locks every fetch/exec down to 'self': a
// renderer-side injection then can't pull or exfiltrate to a remote origin, nor
// run injected inline script. `style-src 'unsafe-inline'` is required for React
// inline styles + Tailwind's runtime. In dev the Vite HMR client needs inline +
// eval script and a websocket, so the policy is relaxed (ELECTRON_RENDERER_URL is
// set only in dev).
function contentSecurityPolicy(dev: boolean): string {
  return [
    "default-src 'none'",
    `script-src 'self'${dev ? " 'unsafe-inline' 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: http: https:" : ""}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function createWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const initial = savedBounds ? reconcileBounds(savedBounds) : defaultBounds();
  const win = new BrowserWindow({
    ...initial,
    show: false,
    // Window / taskbar icon on Windows & Linux (ignored on macOS, which uses the
    // bundle's .icns / the dock icon set below).
    icon: appIcon,
    // On macOS, hide the native titlebar so the renderer can paint a unified
    // primary-colored bar across the top (see <TitleBar>). `hiddenInset` keeps
    // the traffic-light buttons but drops the OS chrome; `trafficLightPosition`
    // vertically centers them within the 38px bar the renderer draws. `title: ""`
    // sets the initial value (the renderer's <title> would otherwise show via
    // `page-title-updated`, suppressed below).
    ...(isMac
      ? {
          title: "",
          titleBarStyle: "hiddenInset" as const,
          trafficLightPosition: { x: 16, y: 13 },
        }
      : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isMac) {
    win.on("page-title-updated", (event) => event.preventDefault());
  }

  // Inject the CSP on every response for this window's session (recommended over
  // a <meta> tag, and covers file:// in production). One listener per session —
  // re-registering on a window re-create just replaces it.
  const isDev = !!process.env.ELECTRON_RENDERER_URL;
  win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [contentSecurityPolicy(isDev)],
      },
    });
  });

  // Open external http(s) links in the user's default browser instead of inside
  // the app window. `setWindowOpenHandler` covers `target="_blank"` /
  // `window.open` links; `will-navigate` covers a same-window navigation (a plain
  // `<a href="https://…">` click). The renderer is itself a hash-routed SPA, so
  // its own `#/…` navigations never carry an http(s) protocol and are left alone.
  // In dev the renderer is served from `http://localhost` (`devUrl`), so a
  // same-origin navigation (a full reload) must stay in-window — only off-origin
  // web URLs are diverted to the OS browser.
  const sameOrigin = (url: string): boolean => {
    if (!devUrl) return false;
    try {
      return new URL(url).origin === new URL(devUrl).origin;
    } catch {
      return false;
    }
  };
  const openExternal = (url: string): boolean => {
    if (/^https?:\/\//i.test(url) && !sameOrigin(url)) {
      void shell.openExternal(url);
      return true;
    }
    return false;
  };

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (openExternal(url)) event.preventDefault();
  });

  // History back / forward state (SPEC#layout): the webContents session history
  // is the single source of truth for whether a back / forward entry exists — it
  // natively answers the "is there a forward entry?" question the renderer can't,
  // and (unlike an in-memory index) survives a renderer reload. Push the current
  // `{ canGoBack, canGoForward }` to the renderer on every same-document nav (hash
  // / pushState / history traversal — `did-navigate-in-page`) plus the initial /
  // cross-document load (`did-navigate`), so the ‹ / › chevrons track it. The
  // renderer starts at `{ false, false }` (correct on the board at launch), so an
  // initial push that races ahead of the renderer's subscription is harmless.
  const pushHistoryState = () => {
    const nav = win.webContents.navigationHistory;
    win.webContents.send("todaily:history-state", {
      canGoBack: nav.canGoBack(),
      canGoForward: nav.canGoForward(),
    });
  };
  win.webContents.on("did-navigate-in-page", pushHistoryState);
  win.webContents.on("did-navigate", pushHistoryState);

  win.on("ready-to-show", () => {
    if (savedMaximized) win.maximize();
    win.show();
  });
  win.on("closed", () => {
    mainWindow = null;
  });

  // Track size/position so the next launch restores it. `resized`/`moved` fire
  // once when the user finishes the gesture (unlike the streaming `resize`/`move`
  // events), and the maximize pair keeps the flag current.
  const onBoundsChange = () => persistWindowState(win);
  win.on("resized", onBoundsChange);
  win.on("moved", onBoundsChange);
  win.on("maximize", onBoundsChange);
  win.on("unmaximize", onBoundsChange);

  // electron-vite injects ELECTRON_RENDERER_URL in dev; load the built file
  // (out/renderer/index.html) in production.
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  mainWindow = win;
  return win;
}

// Bring the window to the foreground, re-creating it if it was closed and
// un-minimizing / un-hiding it otherwise. Shared by the tray, the global hotkey,
// the second-instance handler, and macOS dock activation.
function showWindow(): void {
  const win = mainWindow ?? createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Toggle visibility for the tray's left-click: hide if it's up front, surface it
// otherwise. A closed window counts as hidden, so this re-creates it.
function toggleWindow(): void {
  const win = mainWindow;
  if (!win) {
    showWindow();
    return;
  }
  if (win.isVisible() && !win.isMinimized()) win.hide();
  else showWindow();
}

// Single-instance lock (SPEC#storage): only one Todaily runs at a time. A second
// launch fails to get the lock, so it quits — and the primary instance focuses
// its window via `second-instance`.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());

  app.whenReady().then(async () => {
    // macOS dock icon. The packaged app uses the bundle's .icns, so this mainly
    // covers `npm run dev` (where there is no bundle); harmless either way.
    if (process.platform === "darwin") app.dock?.setIcon(appIcon);

    // Boot the persisted store before opening the window. `data.json` lives in
    // the OS app-data dir; absent on first run, the service starts empty (SPEC#persistence).
    const userData = app.getPath("userData");
    const dataPath = join(userData, "data.json");

    // Settings + the Markdown file tree. The vault
    // root defaults to <userData>/vault and is user-configurable via settings;
    // the service is bound to it once at boot (a root change needs a relaunch).
    const settings = new SettingsStore(join(userData, "settings.json"), {
      vaultRoot: join(userData, "vault"),
      enterToSend: true,
      hintBar: true,
      theme: "amber",
      todoSplit: "month",
      dailySplit: "month",
    });
    const loaded = await settings.load();
    const vaultRoot = loaded.vaultRoot ?? join(userData, "vault");
    const vault = new Vault({
      todo: resolveSplit(loaded.todoSplit),
      daily: resolveSplit(loaded.dailySplit),
    });
    // The file-tree backend (vault keys → files under vaultRoot) and the JSON
    // blob backend (data.json under userData) are separate `Blobs` roots.
    const vaultBlobs = new FsBlobs(vaultRoot);
    const dataBlobs = new FsBlobs(userData);

    // Hydrate the cached window state so the first `createWindow` (below) can
    // restore the user's last size/position synchronously.
    settingsStore = settings;
    savedBounds = loaded.windowBounds ?? null;
    savedMaximized = loaded.windowMaximized ?? false;

    const fileStore = new FileStore(dataBlobs, "data.json");
    service = await TodoService.open(fileStore, vault, vaultBlobs);
    console.log(
      `[todaily] store ready at ${dataPath} (${(await service.list()).length} items); vault ${vaultBlobs.label}`,
    );

    // Bind the IPC channels before opening the window so the renderer's first
    // `store.list()` invoke has a handler to hit (SPEC#storage).
    registerIpc(service, settings);

    // Replace Electron's stock menu (its View menu advertises the runtime) with
    // a minimal one; developer items appear only in dev or under TODAILY_DEVTOOLS=1.
    // The macOS "Settings…" item asks the renderer to open its settings overlay.
    installAppMenu({
      openSettings: () => {
        showWindow();
        mainWindow?.webContents.send("todaily:open-settings");
      },
    });

    createWindow();

    // Tray: re-surface / hide / quit (SPEC#storage). Held in `tray` against GC.
    tray = createTray({ show: showWindow, toggle: toggleWindow });

    // Global quick-capture hotkey: bring the app forward and ask the renderer to
    // focus its quick-capture input (SPEC#storage `todaily:focus-capture`).
    registerQuickCapture(() => {
      showWindow();
      mainWindow?.webContents.send("todaily:focus-capture");
    });

    // macOS: re-create a window when the dock icon is clicked and none are open.
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

// Graceful quit: flush any debounced write so the last edits reach disk, THEN
// terminate the process for real. `before-quit` runs synchronously and can't
// await us, so the first quit attempt is cancelled (preventDefault) while we
// flush. We then end the process with `app.exit(0)` rather than re-issuing
// `app.quit()`: a re-entrant `app.quit()` goes back through `before-quit` /
// `will-quit` and can be vetoed or stall there, leaving the window closed but
// the process alive (stranded in the Dock). `app.exit()` skips those events and
// unconditionally exits, so we run the `will-quit` cleanup ourselves first.
// `flush()` is wrapped so a write error still lets the app exit.
let isQuitting = false;

async function gracefulQuit(): Promise<void> {
  if (isQuitting) return; // a quit is already in flight — don't flush twice
  isQuitting = true;
  const pending = service;
  service = null;
  if (pending) {
    try {
      await pending.flush();
    } catch (err) {
      console.error("[todaily] flush on quit failed", err);
    }
  }
  // Flush any debounced window-state write so a resize/move right before quit
  // still reaches disk.
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
    if (settingsStore && savedBounds) {
      try {
        await settingsStore.update({
          windowBounds: savedBounds,
          windowMaximized: savedMaximized,
        });
      } catch (err) {
        console.error("[todaily] window-state flush on quit failed", err);
      }
    }
  }
  // `app.exit()` bypasses `will-quit`, so do its cleanup here.
  unregisterShortcuts();
  tray?.destroy();
  tray = null;
  app.exit(0);
}

app.on("before-quit", (event) => {
  if (isQuitting) return; // cleanup is underway — let the exit proceed
  event.preventDefault();
  void gracefulQuit();
});

// Fallback cleanup for any quit path that reaches `will-quit` without going
// through `gracefulQuit` (e.g. the single-instance-lock early quit). Idempotent
// with the cleanup in `gracefulQuit`.
app.on("will-quit", () => {
  unregisterShortcuts();
  tray?.destroy();
  tray = null;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
