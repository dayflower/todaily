import { join } from "node:path";
import { app, BrowserWindow } from "electron";

// Minimal Electron shell (PLAN-ELECTRON Phase 3). Creates one BrowserWindow and
// loads the renderer — the Vite dev server in development, the built index.html
// otherwise. No store/IPC yet: the renderer runs on the in-memory store inside
// this window. The preload bridge and service arrive in Phases 4–5.
//
// Security baseline (SPEC §7, cross-cutting §8): contextIsolation on,
// nodeIntegration off, sandbox on. The preload is the only renderer↔main seam.

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    show: false,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.on("ready-to-show", () => win.show());

  // electron-vite injects ELECTRON_RENDERER_URL in dev; load the built file
  // (out/renderer/index.html) in production.
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(() => {
  createWindow();

  // macOS: re-create a window when the dock icon is clicked and none are open.
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
