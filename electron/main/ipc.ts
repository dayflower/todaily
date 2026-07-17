// IPC layer (SPEC#storage).
//
// Registers one `ipcMain.handle` per invoke channel. The environment-neutral
// channels come from the shared dispatch table (backend/dispatch.ts) that
// the Node HTTP server consumes too, so a new verb is one row there and both
// transports get it. Handlers stay thin — marshalling only; all logic (diffing,
// events, guards, atomic writes) lives in the service. Entries flagged as
// main-initiated mutations (`resync` / `notice`, see `ChannelEntry`) get the
// Electron behaviors layered on here: a store-changed broadcast so every
// renderer re-syncs, and an OS notification when the entry yields one. The
// preload bridge (electron/preload) is the renderer's only door to these.
//
// Only the two folder pickers are registered by hand — they pop a native dialog,
// so they can't live in the environment-neutral table.

import {
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  type OpenDialogOptions,
} from "electron";
import { type DispatchContext, dispatch } from "../../backend/dispatch";
import type { SettingsApi } from "../../backend/settings";
import type { TodoService } from "../../backend/store/service";
import { CHANNELS } from "../../client/store/channels";
import { notify } from "./integrations/notifications";

// Only the app window's top frame may invoke privileged channels. Reject any
// subframe (e.g. an injected <iframe>): the channels expose file read/write and
// slash-command execution, so a renderer-side injection that spawned a frame
// must not reach them. There is no <webview> / remote content, so a top-level
// sender is always our bundled renderer. `senderFrame` is null once a frame is
// disposed — treat that as untrusted too.
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return frame != null && frame.parent == null;
}

// Tell every renderer to re-sync after main mutated the data itself (SPEC#storage)
// — the renderer re-runs `store.list()` on this. Broadcast to all windows
// (including the sender) so the single-window case and any future multi-window
// case behave the same.
function broadcastStoreChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("todaily:store-changed");
  }
}

// Ask the user for the vault root folder; `null` if they cancel. Anchored to the
// focused window so the dialog is modal.
async function pickFolder(): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow() ?? undefined;
  const opts: OpenDialogOptions = {
    title: "Choose the Todaily vault folder",
    properties: ["openDirectory", "createDirectory"],
  };
  const result = win
    ? await dialog.showOpenDialog(win, opts)
    : await dialog.showOpenDialog(opts);
  return result.canceled || result.filePaths.length === 0
    ? null
    : result.filePaths[0];
}

export function registerIpc(service: TodoService, settings: SettingsApi): void {
  // Electron always persists to the local filesystem — never the S3 backend.
  const ctx: DispatchContext = { service, settings, storageMode: "fs" };

  // Register every environment-neutral channel from the shared table, layering
  // the Electron re-sync/notification behaviors on the entries that declare
  // them (end-of-day / undo-end-of-day / restore).
  for (const [channel, entry] of Object.entries(dispatch)) {
    ipcMain.handle(channel, async (e, ...args: unknown[]) => {
      if (!isTrustedSender(e))
        throw new Error(`Untrusted IPC sender: ${channel}`);
      const result = await entry.handler(ctx, args);
      if (
        entry.resync === "always" ||
        (entry.resync === "if-truthy" && result)
      ) {
        broadcastStoreChanged();
      }
      const message = entry.notice?.(result);
      if (message) notify("Todaily", message);
      return result;
    });
  }

  // Changing the vault root does not move existing files and takes effect on the
  // next launch (documented first cut); `null` if the picker is cancelled.
  ipcMain.handle(CHANNELS.setVaultRoot, async (e) => {
    if (!isTrustedSender(e))
      throw new Error("Untrusted IPC sender: set-vault-root");
    const root = await pickFolder();
    if (!root) return settings.load();
    return settings.update({ vaultRoot: root });
  });

  // Pick the slash-commands directory (mirrors set-vault-root). Unlike the vault
  // root this takes effect immediately — the command handlers re-read the
  // directory from settings on every call. `null` if the picker is cancelled.
  ipcMain.handle(CHANNELS.setCommandsDir, async (e) => {
    if (!isTrustedSender(e))
      throw new Error("Untrusted IPC sender: set-commands-dir");
    const dir = await pickFolder();
    if (!dir) return settings.load();
    return settings.update({ commandsDir: dir });
  });
}
