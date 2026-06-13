import { join } from "node:path";
import { app, BrowserWindow, shell, type Tray } from "electron";
import {
  registerQuickCapture,
  unregisterShortcuts,
} from "./integrations/shortcuts";
import { createTray } from "./integrations/tray";
import { registerIpc } from "./ipc";
import { SettingsStore } from "./settings";
import { FileStore } from "./store/fileStore";
import { TodoService } from "./store/service";
import { Vault } from "./store/vault";

// Electron shell. Creates one BrowserWindow and loads the renderer — the Vite
// dev server in development, the built index.html otherwise.
//
// Phase 5 (PLAN-ELECTRON): the renderer talks to the authoritative, persisted
// TodoService over IPC. `registerIpc` wires `ipcMain.handle` channels (SPEC §6.3)
// that delegate to the service; the preload bridge exposes them as
// `window.todaily`, which the renderer's IpcStore consumes.
//
// Phase 6: OS integration — a single-instance lock (a second launch focuses the
// running window), a tray icon that re-surfaces / hides the window, and a global
// quick-capture hotkey that brings the app forward and focuses the renderer's
// quick-capture input (`todaily:focus-capture`).
//
// Security baseline (SPEC §7, cross-cutting §8): contextIsolation on,
// nodeIntegration off, sandbox on. The preload is the only renderer↔main seam.

// The persisted store, initialized on app ready (see whenReady). `registerIpc`
// binds the invoke channels to this.
let service: TodoService | null = null;
// The single window, tracked so the tray, the global hotkey, and a second-launch
// can re-surface it. Cleared on close (createWindow re-creates on demand).
let mainWindow: BrowserWindow | null = null;
// Held to keep the tray from being garbage-collected.
let tray: Tray | null = null;

function createWindow(): BrowserWindow {
  const isMac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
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

  win.on("ready-to-show", () => win.show());
  win.on("closed", () => {
    mainWindow = null;
  });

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

// Single-instance lock (SPEC §7): only one Todaily runs at a time. A second
// launch fails to get the lock, so it quits — and the primary instance focuses
// its window via `second-instance`.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());

  app.whenReady().then(async () => {
    // Boot the persisted store before opening the window. `data.json` lives in
    // the OS app-data dir; absent on first run, the service starts empty (§6.2).
    const userData = app.getPath("userData");
    const dataPath = join(userData, "data.json");

    // Settings + the Markdown file tree (PLAN-FILE-STORAGE Phase 5.1). The vault
    // root defaults to <userData>/vault and is user-configurable via settings;
    // the service is bound to it once at boot (a root change needs a relaunch).
    const settings = new SettingsStore(join(userData, "settings.json"), {
      vaultRoot: join(userData, "vault"),
      enterToSend: true,
      hintBar: true,
    });
    const { vaultRoot } = await settings.load();
    const vault = new Vault(vaultRoot ?? join(userData, "vault"));

    const fileStore = new FileStore(dataPath);
    service = await TodoService.open(fileStore, vault);
    console.log(
      `[todaily] store ready at ${dataPath} (${(await service.list()).length} items); vault ${vault.root}`,
    );

    // Bind the IPC channels before opening the window so the renderer's first
    // `store.list()` invoke has a handler to hit (SPEC §6.3).
    registerIpc(service, settings);

    createWindow();

    // Tray: re-surface / hide / quit (SPEC §7). Held in `tray` against GC.
    tray = createTray({ show: showWindow, toggle: toggleWindow });

    // Global quick-capture hotkey: bring the app forward and ask the renderer to
    // focus its quick-capture input (SPEC §6.3 `todaily:focus-capture`).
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
