import { join } from "node:path";
import { app, BrowserWindow, type Tray } from "electron";
import { DEFAULT_SETTINGS, openTodoService } from "../../backend/bootstrap";
import { SettingsStore } from "../../backend/settings";
import { FsBlobs } from "../../backend/store/blobs";
import type { TodoService } from "../../backend/store/service";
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
import { WindowStateKeeper } from "./integrations/windowState";
import { registerIpc } from "./ipc";
import { installGracefulQuit } from "./lifecycle";
import { createMainWindows } from "./mainWindow";

// Electron boot script. Creates one BrowserWindow (mainWindow.ts) and loads the
// renderer — the Vite dev server in development, the built index.html otherwise.
//
// The renderer talks to the authoritative, persisted TodoService over IPC.
// `registerIpc` wires `ipcMain.handle` channels (SPEC#storage) that delegate to
// the service; the preload bridge exposes them as `window.todaily`, which the
// renderer's IpcStore consumes.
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
// Held to keep the tray from being garbage-collected.
let tray: Tray | null = null;

// Window size/position persistence + the single-window controller built on it.
const windowState = new WindowStateKeeper();
const windows = createMainWindows(windowState);

// Single-instance lock (SPEC#storage): only one Todaily runs at a time. A second
// launch fails to get the lock, so it quits — and the primary instance focuses
// its window via `second-instance`.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => windows.show());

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
      ...DEFAULT_SETTINGS,
      vaultRoot: join(userData, "vault"),
    });
    const loaded = await settings.load();
    const vaultRoot = loaded.vaultRoot ?? join(userData, "vault");
    // The file-tree backend (vault keys → files under vaultRoot) and the JSON
    // blob backend (data.json under userData) are separate `Blobs` roots.
    const vaultBlobs = new FsBlobs(vaultRoot);
    const dataBlobs = new FsBlobs(userData);

    // Hydrate the cached window state so the first `windows.create()` (below)
    // can restore the user's last size/position synchronously.
    windowState.hydrate(settings, loaded);

    service = await openTodoService({
      dataBlobs,
      vaultBlobs,
      settings: loaded,
    });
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
        windows.show();
        windows.current()?.webContents.send("todaily:open-settings");
      },
    });

    windows.create();

    // Tray: re-surface / hide / quit (SPEC#storage). Held in `tray` against GC.
    tray = createTray({ show: windows.show, toggle: windows.toggle });

    // Global quick-capture hotkey: bring the app forward and ask the renderer to
    // focus its quick-capture input (SPEC#storage `todaily:focus-capture`).
    registerQuickCapture(() => {
      windows.show();
      windows.current()?.webContents.send("todaily:focus-capture");
    });

    // macOS: re-create a window when the dock icon is clicked and none are open.
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) windows.create();
    });
  });
}

// Graceful quit (lifecycle.ts): flush the store + any debounced window-state
// write, then clean up the tray / global shortcuts and exit for real.
// `flush()` is wrapped so a write error still lets the app exit.
installGracefulQuit({
  flush: async () => {
    const pending = service;
    service = null;
    if (pending) {
      try {
        await pending.flush();
      } catch (err) {
        console.error("[todaily] flush on quit failed", err);
      }
    }
    await windowState.flush();
  },
  cleanup: () => {
    unregisterShortcuts();
    tray?.destroy();
    tray = null;
  },
});
