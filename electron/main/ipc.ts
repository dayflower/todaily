// IPC layer (SPEC#storage).
//
// Registers one `ipcMain.handle` per invoke channel. The environment-neutral
// channels come from the shared dispatch table (backend/dispatch.ts) that
// the Node HTTP server consumes too, so a new verb is one row there and both
// transports get it. Handlers stay thin — marshalling only; all logic (diffing,
// events, guards, atomic writes) lives in the service. The preload bridge
// (electron/preload) is the renderer's only door to these.
//
// Five channels are registered here by hand instead of through the table because
// their behavior is Electron-specific: `end-of-day` / `undo-end-of-day` /
// `restore` broadcast a store-changed (and EOD notifies), and `set-vault-root` /
// `set-commands-dir` pop a native folder picker.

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

// Channels the table skips: handled by the bespoke registrations below. The
// folder pickers are not in the table at all (transport-specific by design);
// these three ARE, but Electron wraps them with re-sync/notification behavior.
const TRANSPORT_SPECIFIC = new Set<string>([
  CHANNELS.endOfDay,
  CHANNELS.undoEndOfDay,
  CHANNELS.restore,
]);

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

  // Bulk-register every environment-neutral channel from the shared table.
  for (const [channel, handler] of Object.entries(dispatch)) {
    if (TRANSPORT_SPECIFIC.has(channel)) continue;
    ipcMain.handle(channel, (e, ...args: unknown[]) => {
      if (!isTrustedSender(e))
        throw new Error(`Untrusted IPC sender: ${channel}`);
      return handler(ctx, args);
    });
  }

  // End-of-day (SPEC#timeline) — the single pipeline: mirror today's items to
  // files, write the daily log under the vault, archive done items, then clear
  // the day's logs + events. A main-initiated mutation, so broadcast a
  // store-changed for every renderer to re-sync. `null` means no vault.
  ipcMain.handle(CHANNELS.endOfDay, async (e) => {
    if (!isTrustedSender(e))
      throw new Error("Untrusted IPC sender: end-of-day");
    const summary = await service.endOfDay();
    broadcastStoreChanged();
    if (summary) {
      notify(
        "Todaily",
        `Exported the day's log; archived ${summary.archivedCount} item(s).`,
      );
    }
    return summary;
  });

  // Undo end-of-day (SPEC#timeline): restore the day's streams from the
  // session-only snapshot EOD took. A main-initiated mutation, so broadcast
  // store-changed when something was restored. Returns false when there is
  // nothing to undo.
  ipcMain.handle(CHANNELS.undoEndOfDay, async (e) => {
    if (!isTrustedSender(e))
      throw new Error("Untrusted IPC sender: undo-end-of-day");
    const restored = await service.undoEndOfDay();
    if (restored) broadcastStoreChanged();
    return restored;
  });

  // Restore is a main-initiated mutation (it pushes back into `items` and drops
  // the index row), so broadcast a store-changed alongside the returned item.
  ipcMain.handle(CHANNELS.restore, async (e, id: string) => {
    if (!isTrustedSender(e)) throw new Error("Untrusted IPC sender: restore");
    const restored = await service.restore(id);
    broadcastStoreChanged();
    return restored;
  });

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
