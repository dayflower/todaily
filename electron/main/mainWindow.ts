import { join } from "node:path";
import { BrowserWindow, shell } from "electron";
// Generated from icons/app.png by `npm run gen:icons`. `?asset&asarUnpack`
// resolves to an on-disk path in both dev and the packaged app (kept outside the
// asar so nativeImage / dock.setIcon can read it).
import appIcon from "../../resources/icon.png?asset&asarUnpack";
import type { WindowStateKeeper } from "./integrations/windowState";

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

export interface MainWindows {
  /** Create the single BrowserWindow and load the renderer. */
  create: () => BrowserWindow;
  /** Bring the window to the foreground, re-creating it if it was closed and
   * un-minimizing / un-hiding it otherwise. Shared by the tray, the global
   * hotkey, the second-instance handler, and macOS dock activation. */
  show: () => void;
  /** Toggle visibility for the tray's left-click: hide if it's up front,
   * surface it otherwise. A closed window counts as hidden, so this
   * re-creates it. */
  toggle: () => void;
  /** The live window, or null after close (create re-creates on demand). */
  current: () => BrowserWindow | null;
}

// The single-main-window controller: `createWindow` plus the tracked
// `mainWindow` reference (cleared on close) and the show / toggle actions that
// re-surface it. Window creation covers the security baseline (SPEC#storage,
// cross-cutting SPEC#non-goals — contextIsolation on, nodeIntegration off,
// sandbox on, the CSP above), the external-link policy, the macOS unified
// titlebar, and the history-state push (SPEC#layout).
export function createMainWindows(windowState: WindowStateKeeper): MainWindows {
  // The single window, tracked so the tray, the global hotkey, and a
  // second-launch can re-surface it. Cleared on close.
  let mainWindow: BrowserWindow | null = null;

  function createWindow(): BrowserWindow {
    const isMac = process.platform === "darwin";
    const win = new BrowserWindow({
      ...windowState.initialBounds(),
      show: false,
      // Window / taskbar icon on Windows & Linux (ignored on macOS, which uses the
      // bundle's .icns / the dock icon set at boot).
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
    win.webContents.session.webRequest.onHeadersReceived(
      (details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [contentSecurityPolicy(isDev)],
          },
        });
      },
    );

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
      if (windowState.shouldMaximize) win.maximize();
      win.show();
    });
    win.on("closed", () => {
      mainWindow = null;
    });

    // Persist size/position changes so the next launch restores them.
    windowState.track(win);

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

  function showWindow(): void {
    const win = mainWindow ?? createWindow();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  function toggleWindow(): void {
    const win = mainWindow;
    if (!win) {
      showWindow();
      return;
    }
    if (win.isVisible() && !win.isMinimized()) win.hide();
    else showWindow();
  }

  return {
    create: createWindow,
    show: showWindow,
    toggle: toggleWindow,
    current: () => mainWindow,
  };
}
