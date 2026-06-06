// IPC layer (PLAN-ELECTRON Phase 5, SPEC §6.3).
//
// Registers one `ipcMain.handle` per invoke channel, each delegating to the
// authoritative TodoService (Phase 4). Handlers stay thin — marshalling only;
// all logic (diffing, events, guards, atomic writes) lives in the service. The
// preload bridge (electron/preload) is the renderer's only door to these.

import {
  BrowserWindow,
  dialog,
  ipcMain,
  type OpenDialogOptions,
} from "electron";
import type { Item, NewItem } from "../../client/domain/types";
import { exportItems } from "./export/obsidian";
import { notify } from "./integrations/notifications";
import type { TodoService } from "./store/service";

// Tell every renderer to re-sync after main mutated the data itself (SPEC §4.4 /
// §6.3) — the renderer re-runs `store.list()` on this. Broadcast to all windows
// (including the sender) so the single-window case and any future multi-window
// case behave the same.
function broadcastStoreChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("todaily:store-changed");
  }
}

// Ask the user for an export destination folder; `null` if they cancel. Anchored
// to the focused window so the dialog is modal to the app.
async function pickExportDir(): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow() ?? undefined;
  const opts: OpenDialogOptions = {
    title: "Export Todaily items to folder",
    properties: ["openDirectory", "createDirectory"],
  };
  const result = win
    ? await dialog.showOpenDialog(win, opts)
    : await dialog.showOpenDialog(opts);
  return result.canceled || result.filePaths.length === 0
    ? null
    : result.filePaths[0];
}

export function registerIpc(service: TodoService): void {
  // Reads.
  ipcMain.handle("todaily:list", () => service.list());
  ipcMain.handle("todaily:get", (_e, id: string) => service.get(id));
  ipcMain.handle("todaily:events", (_e, itemId: string) =>
    service.events(itemId),
  );

  // Writes — each diffs + appends events atomically with the blob write.
  ipcMain.handle("todaily:create", (_e, input: NewItem) =>
    service.create(input),
  );
  ipcMain.handle("todaily:update", (_e, id: string, patch: Partial<Item>) =>
    service.update(id, patch),
  );
  ipcMain.handle("todaily:remove", (_e, id: string) => service.remove(id));
  ipcMain.handle("todaily:reorder", (_e, orderedIds: string[]) =>
    service.reorder(orderedIds),
  );

  // Manual end-of-day archive (SPEC §5.1) — a main-initiated mutation, so push a
  // store-changed for every renderer to re-sync (besides the Item[] it returns).
  ipcMain.handle("todaily:archive-done", async () => {
    const updated = await service.archiveDone();
    if (updated.length > 0) {
      broadcastStoreChanged();
      // An OS-level confirmation for the discrete batch action, beyond the
      // renderer's transient toast (Phase 6 notifications).
      notify("Todaily", `Archived ${updated.length} done item(s).`);
    }
    return updated;
  });

  // One-way export (SPEC §8) — pick a folder, render the current items into it.
  ipcMain.handle("todaily:export", async () => {
    const dir = await pickExportDir();
    if (!dir) return null;
    return exportItems(await service.list(), dir);
  });

  // --- Activity log (PLAN-ACTIVITY Phase C, SPEC §3.7 / §5.10) ------------
  // Thin pass-throughs to the service, like the item channels above. `logs` are
  // their own stream — append/edit/remove do NOT emit ItemEvents (service docs).

  ipcMain.handle("todaily:timeline", () => service.timeline());
  ipcMain.handle("todaily:log-append", (_e, body: string) =>
    service.appendLog(body),
  );
  ipcMain.handle("todaily:log-edit", (_e, id: string, body: string) =>
    service.editLog(id, body),
  );
  ipcMain.handle("todaily:log-remove", (_e, id: string) =>
    service.removeLog(id),
  );

  // End-of-day (SPEC §3.7 / §5.10) — pick a folder, export the day's timeline to
  // `YYYY-MM-DD.md`, then clear the day's notes. A main-initiated mutation (it
  // drops `logs`), so broadcast a store-changed for every renderer to re-sync the
  // timeline (like archive-done). Cancelling the dialog aborts — nothing cleared.
  ipcMain.handle("todaily:end-of-day", async () => {
    const dir = await pickExportDir();
    if (!dir) return null;
    const summary = await service.endOfDay(dir);
    broadcastStoreChanged();
    notify("Todaily", `Exported the day's log to ${summary.dir}.`);
    return summary;
  });
}
