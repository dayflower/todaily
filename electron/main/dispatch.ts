// Shared transport dispatch table (SPEC#storage, notes/MULTI-TARGET.ja.md phase A).
//
// One "channel name → service method" map that BOTH transports iterate: the
// Electron IPC layer (electron/main/ipc.ts) and the Node HTTP server
// (server/app.ts). A new verb is a single row here and both transports pick it
// up — no drift between IPC and HTTP handlers.
//
// Electron-free on purpose: this is imported by the Node-server build, which must
// not pull `electron`. The few channels whose behavior diverges by transport
// (folder pickers, store-changed broadcasts, the EOD notification) are NOT here —
// each transport registers those itself.

import type {
  MeetingItem,
  NewTaskItem,
  TaskItem,
  WikiPage,
} from "../../client/domain/types";
import type { AppSettings } from "../../client/store/types";
import type { SettingsApi } from "./settings";
import { listCommands, runCommand } from "./store/commandService";
import type { TodoService } from "./store/service";

// What a dispatch handler needs: the authoritative service and the settings
// store. `settings` is typed against the SettingsApi interface so the Node server
// can pass its environment-variable-backed implementation.
export interface DispatchContext {
  service: TodoService;
  settings: SettingsApi;
}

type Handler = (ctx: DispatchContext, args: unknown[]) => unknown;

// Every environment-neutral channel. `end-of-day` / `undo-end-of-day` /
// `restore` are bare service calls here; the IPC transport wraps them with a
// store-changed broadcast (and EOD with a notification), the HTTP transport
// relies on the renderer re-fetching after the call (no push). `set-vault-root`
// / `set-commands-dir` are intentionally absent — each transport registers them
// (IPC pops a folder picker; HTTP is a read-only no-op, the paths come from env).
export const dispatch: Record<string, Handler> = {
  // Reads.
  "todaily:list": ({ service }) => service.list(),
  "todaily:get": ({ service }, [id]) => service.get(id as string),

  // Writes.
  "todaily:create": ({ service }, [input]) =>
    service.create(input as NewTaskItem),
  "todaily:update": ({ service }, [id, patch]) =>
    service.update(id as string, patch as Partial<TaskItem>),
  "todaily:remove": ({ service }, [id]) => service.remove(id as string),
  "todaily:reorder": ({ service }, [orderedIds]) =>
    service.reorder(orderedIds as string[]),

  // Activity log (SPEC#timeline).
  "todaily:timeline": ({ service }) => service.timeline(),
  "todaily:log-append": ({ service }, [body]) =>
    service.appendLog(body as string),
  "todaily:log-command-run": ({ service }, [message]) =>
    service.logCommandRun(message as string),
  "todaily:log-edit": ({ service }, [id, body]) =>
    service.editLog(id as string, body as string),
  "todaily:log-remove": ({ service }, [id]) => service.removeLog(id as string),
  "todaily:log-reply-append": ({ service }, [parentId, body]) =>
    service.appendLogReply(parentId as string, body as string),
  "todaily:log-reply-edit": ({ service }, [parentId, replyId, body]) =>
    service.editLogReply(parentId as string, replyId as string, body as string),
  "todaily:log-reply-remove": ({ service }, [parentId, replyId]) =>
    service.removeLogReply(parentId as string, replyId as string),

  // Meetings (right-pane Meetings list).
  "todaily:meetings-list": ({ service }) => service.listMeetings(),
  "todaily:meeting-get": ({ service }, [id]) =>
    service.getMeeting(id as string),
  "todaily:meetings-add": ({ service }, [titles]) =>
    service.addMeetings(titles as string[]),
  "todaily:meeting-update": ({ service }, [id, patch]) =>
    service.updateMeeting(id as string, patch as Partial<MeetingItem>),
  "todaily:meeting-remove": ({ service }, [id]) =>
    service.removeMeeting(id as string),
  "todaily:meetings-reorder": ({ service }, [orderedIds]) =>
    service.reorderMeetings(orderedIds as string[]),

  // Daily notes (SPEC#timeline).
  "todaily:daily-notes-get": ({ service }) => service.getDailyNotes(),
  "todaily:daily-notes-save": ({ service }, [body]) =>
    service.saveDailyNotes(body as string),

  // End-of-day pipeline. Bare here; transports add re-sync semantics.
  "todaily:end-of-day": ({ service }) => service.endOfDay(),
  "todaily:undo-end-of-day": ({ service }) => service.undoEndOfDay(),

  // Working-day session.
  "todaily:start-day": ({ service }) => service.startDay(),
  "todaily:session-state": ({ service }) => service.getSessionState(),
  "todaily:daily-exists": ({ service }) => service.dailyLogExists(),

  // Archived items, sourced from the file tree.
  "todaily:archived-refs": ({ service }) => service.archivedRefs(),
  "todaily:get-archived": ({ service }, [id]) =>
    service.getArchived(id as string),
  "todaily:restore": ({ service }, [id]) => service.restore(id as string),

  // Settings (the read + renderer-owned preference patch; the path setters are
  // transport-specific, see above).
  "todaily:get-settings": ({ settings }) => settings.load(),
  "todaily:update-settings": ({ settings }, [patch]) =>
    settings.update(patch as Partial<AppSettings>),

  // Slash commands (SPEC#commands). The directory + vault root are resolved from
  // settings per call, so changing the directory needs no restart.
  "todaily:commands-list": async ({ settings }) => {
    const { commandsDir } = await settings.load();
    return listCommands(commandsDir);
  },
  "todaily:command-run": async ({ settings }, [name, args]) => {
    const { commandsDir, vaultRoot } = await settings.load();
    return runCommand(commandsDir, vaultRoot, name as string, args as string[]);
  },

  // Standalone Wiki pages (SPEC#wiki).
  "todaily:wiki-get": ({ service }, [name]) => service.getWiki(name as string),
  "todaily:wiki-save": ({ service }, [page]) =>
    service.saveWiki(page as WikiPage),
  "todaily:wiki-list": ({ service }) => service.listWiki(),
  "todaily:wiki-rename": ({ service }, [from, page]) =>
    service.renameWiki(from as string, page as WikiPage),
  "todaily:wiki-remove": ({ service }, [name]) =>
    service.removeWiki(name as string),

  // Cross-cutting tag search + index (SPEC#tags).
  "todaily:search-tag": ({ service }, [tag]) =>
    service.searchTag(tag as string),
  "todaily:list-tags": ({ service }) => service.listTags(),
};
