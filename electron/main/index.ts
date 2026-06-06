import { join } from "node:path";
import { app, BrowserWindow } from "electron";
import { registerIpc } from "./ipc";
import { FileStore } from "./store/fileStore";
import { TodoService } from "./store/service";

// Electron shell. Creates one BrowserWindow and loads the renderer — the Vite
// dev server in development, the built index.html otherwise.
//
// Phase 5 (PLAN-ELECTRON): the renderer now talks to the authoritative, persisted
// TodoService over IPC. `registerIpc` wires `ipcMain.handle` channels (SPEC §6.3)
// that delegate to the service; the preload bridge exposes them as
// `window.todaily`, which the renderer's IpcStore consumes. The service owns
// `userData/data.json` (SPEC §6.2).
//
// Security baseline (SPEC §7, cross-cutting §8): contextIsolation on,
// nodeIntegration off, sandbox on. The preload is the only renderer↔main seam.

// The persisted store, initialized on app ready (see whenReady). `registerIpc`
// binds the invoke channels to this.
let service: TodoService | null = null;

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

app.whenReady().then(async () => {
  // Boot the persisted store before opening the window. `data.json` lives in the
  // OS app-data dir; absent on first run, the service starts empty (SPEC §6.2).
  const dataPath = join(app.getPath("userData"), "data.json");
  const fileStore = new FileStore(dataPath);
  service = await TodoService.open(fileStore);
  console.log(
    `[todaily] store ready at ${dataPath} (${(await service.list()).length} items)`,
  );

  // Bind the IPC channels before opening the window so the renderer's first
  // `store.list()` invoke has a handler to hit (SPEC §6.3).
  registerIpc(service);

  createWindow();

  // macOS: re-create a window when the dock icon is clicked and none are open.
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Flush any debounced write before exiting so the last edits reach disk.
app.on("before-quit", async (event) => {
  if (!service) return;
  const pending = service;
  service = null;
  event.preventDefault();
  await pending.flush();
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
