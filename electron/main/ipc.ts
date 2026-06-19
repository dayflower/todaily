// IPC layer (SPEC#storage).
//
// Registers one `ipcMain.handle` per invoke channel, each delegating to the
// authoritative TodoService. Handlers stay thin — marshalling only;
// all logic (diffing, events, guards, atomic writes) lives in the service. The
// preload bridge (electron/preload) is the renderer's only door to these.

import {
  BrowserWindow,
  dialog,
  ipcMain,
  type OpenDialogOptions,
} from "electron";
import type {
  MeetingItem,
  NewTaskItem,
  TaskItem,
  WikiPage,
} from "../../client/domain/types";
import type { AppSettings } from "../../client/store/types";
import { notify } from "./integrations/notifications";
import type { SettingsStore } from "./settings";
import { listCommands, runCommand } from "./store/commandService";
import type { TodoService } from "./store/service";

// Tell every renderer to re-sync after main mutated the data itself (SPEC#storage /
// SPEC#storage) — the renderer re-runs `store.list()` on this. Broadcast to all windows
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

export function registerIpc(
  service: TodoService,
  settings: SettingsStore,
): void {
  // Reads.
  ipcMain.handle("todaily:list", () => service.list());
  ipcMain.handle("todaily:get", (_e, id: string) => service.get(id));

  // Writes — each appends curated events atomically with the blob write.
  ipcMain.handle("todaily:create", (_e, input: NewTaskItem) =>
    service.create(input),
  );
  ipcMain.handle("todaily:update", (_e, id: string, patch: Partial<TaskItem>) =>
    service.update(id, patch),
  );
  ipcMain.handle("todaily:remove", (_e, id: string) => service.remove(id));
  ipcMain.handle("todaily:reorder", (_e, orderedIds: string[]) =>
    service.reorder(orderedIds),
  );

  // --- Activity log (SPEC#timeline / SPEC#timeline) ----------------------------------
  // Thin pass-throughs to the service, like the item channels above. `logs` are
  // their own stream — append/edit/remove do NOT emit ItemEvents (service docs).

  ipcMain.handle("todaily:timeline", () => service.timeline());
  ipcMain.handle("todaily:log-append", (_e, body: string) =>
    service.appendLog(body),
  );
  // Standalone `command.run` system line (SPEC#commands) — renderer-driven like
  // the log channels, so no store-changed broadcast (the renderer re-reads the
  // timeline itself after running a command).
  ipcMain.handle("todaily:log-command-run", (_e, message: string) =>
    service.logCommandRun(message),
  );
  ipcMain.handle("todaily:log-edit", (_e, id: string, body: string) =>
    service.editLog(id, body),
  );
  ipcMain.handle("todaily:log-remove", (_e, id: string) =>
    service.removeLog(id),
  );
  // One-level note replies (SPEC#timeline) — renderer-driven like the log channels,
  // so no store-changed broadcast (the renderer re-reads the timeline itself).
  ipcMain.handle(
    "todaily:log-reply-append",
    (_e, parentId: string, body: string) =>
      service.appendLogReply(parentId, body),
  );
  ipcMain.handle(
    "todaily:log-reply-edit",
    (_e, parentId: string, replyId: string, body: string) =>
      service.editLogReply(parentId, replyId, body),
  );
  ipcMain.handle(
    "todaily:log-reply-remove",
    (_e, parentId: string, replyId: string) =>
      service.removeLogReply(parentId, replyId),
  );

  // --- Meetings (right-pane Meetings list) -------------------------------
  // Day-scoped, renderer-driven (like the log channels), so no store-changed
  // broadcast — the renderer applies its own optimistic update. The EOD pipeline
  // (which mirrors + clears meetings) already broadcasts.
  ipcMain.handle("todaily:meetings-list", () => service.listMeetings());
  ipcMain.handle("todaily:meeting-get", (_e, id: string) =>
    service.getMeeting(id),
  );
  ipcMain.handle("todaily:meetings-add", (_e, titles: string[]) =>
    service.addMeetings(titles),
  );
  ipcMain.handle(
    "todaily:meeting-update",
    (_e, id: string, patch: Partial<MeetingItem>) =>
      service.updateMeeting(id, patch),
  );
  ipcMain.handle("todaily:meeting-remove", (_e, id: string) =>
    service.removeMeeting(id),
  );
  ipcMain.handle("todaily:meetings-reorder", (_e, orderedIds: string[]) =>
    service.reorderMeetings(orderedIds),
  );

  // --- Daily notes (SPEC#timeline) -------------------------------------------
  // Day-scoped, renderer-driven (like the log/meeting channels) — autosaved on
  // edit, no store-changed broadcast. The EOD pipeline exports + clears it (and
  // already broadcasts).
  ipcMain.handle("todaily:daily-notes-get", () => service.getDailyNotes());
  ipcMain.handle("todaily:daily-notes-save", (_e, body: string) =>
    service.saveDailyNotes(body),
  );

  // End-of-day (SPEC#timeline / SPEC#timeline) — the single
  // pipeline: mirror today's items to files, write the daily log under the vault,
  // archive done items into the file tree, then clear the day's logs + events. A
  // main-initiated mutation (it drops items + the day's streams), so broadcast a
  // store-changed for every renderer to re-sync. `null` means no vault.
  ipcMain.handle("todaily:end-of-day", async () => {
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

  // Undo end-of-day (SPEC#timeline): restore the day's streams (logs / meetings /
  // notes) from the session-only snapshot EOD took before clearing them. A
  // main-initiated mutation, so broadcast store-changed when something was
  // restored. Returns false when there is nothing to undo. Does NOT un-archive
  // items or touch the daily/meeting files EOD wrote (by design).
  ipcMain.handle("todaily:undo-end-of-day", async () => {
    const restored = await service.undoEndOfDay();
    if (restored) broadcastStoreChanged();
    return restored;
  });

  // --- Working-day session ------------------------------------------------
  // Renderer-driven (no store-changed broadcast), like the meeting/notes reads:
  // `start-day` opens the session (the empty-state button), `session-state` is the
  // renderer's read for the greeting, `daily-exists` lets `Start day` warn before
  // overwriting today's daily file.
  ipcMain.handle("todaily:start-day", () => service.startDay());
  ipcMain.handle("todaily:session-state", () => service.getSessionState());
  ipcMain.handle("todaily:daily-exists", () => service.dailyLogExists());

  // --- Archived items, sourced from the file tree (Phase 6) --------------
  ipcMain.handle("todaily:archived-refs", () => service.archivedRefs());
  ipcMain.handle("todaily:get-archived", (_e, id: string) =>
    service.getArchived(id),
  );
  // Restore is a main-initiated mutation (it pushes back into `items` and drops
  // the index row), so broadcast a store-changed alongside the returned item.
  ipcMain.handle("todaily:restore", async (_e, id: string) => {
    const restored = await service.restore(id);
    broadcastStoreChanged();
    return restored;
  });

  // --- Settings (Phase 5.1) ----------------------------------------------
  ipcMain.handle("todaily:get-settings", () => settings.load());
  // Changing the vault root does not move existing files and takes effect on the
  // next launch (documented first cut); `null` if the picker is cancelled.
  ipcMain.handle("todaily:set-vault-root", async () => {
    const root = await pickFolder();
    if (!root) return settings.load();
    return settings.setVaultRoot(root);
  });
  // Renderer-owned preference patch (e.g. `enterToSend`); applies immediately.
  ipcMain.handle("todaily:update-settings", (_e, patch: Partial<AppSettings>) =>
    settings.update(patch),
  );
  // Pick the slash-commands directory (mirrors set-vault-root). Unlike the vault
  // root this takes effect immediately — the command handlers re-read the
  // directory from settings on every call. `null` if the picker is cancelled.
  ipcMain.handle("todaily:set-commands-dir", async () => {
    const dir = await pickFolder();
    if (!dir) return settings.load();
    return settings.update({ commandsDir: dir });
  });

  // --- Slash commands (SPEC#commands) ------------------------------------
  // Discover + run external executable scripts from the configured directory.
  // The directory (and vault root, passed to the child as a context env var) are
  // resolved from settings per call, so changing the directory needs no restart.
  ipcMain.handle("todaily:commands-list", async () => {
    const { commandsDir } = await settings.load();
    return listCommands(commandsDir);
  });
  ipcMain.handle(
    "todaily:command-run",
    async (_e, name: string, args: string[]) => {
      const { commandsDir, vaultRoot } = await settings.load();
      return runCommand(commandsDir, vaultRoot, name, args);
    },
  );

  // --- Standalone Wiki pages, backed by the file tree (SPEC#wiki) ---------
  // Thin pass-throughs; the service reads/writes `wiki/<slug>.md` (no data.json
  // mutation), so no store-changed broadcast is needed.
  ipcMain.handle("todaily:wiki-get", (_e, name: string) =>
    service.getWiki(name),
  );
  ipcMain.handle("todaily:wiki-save", (_e, page: WikiPage) =>
    service.saveWiki(page),
  );
  ipcMain.handle("todaily:wiki-list", () => service.listWiki());
  ipcMain.handle("todaily:wiki-rename", (_e, from: string, page: WikiPage) =>
    service.renameWiki(from, page),
  );
  ipcMain.handle("todaily:wiki-remove", (_e, name: string) =>
    service.removeWiki(name),
  );
  ipcMain.handle("todaily:search-tag", (_e, tag: string) =>
    service.searchTag(tag),
  );
  ipcMain.handle("todaily:list-tags", () => service.listTags());
}
