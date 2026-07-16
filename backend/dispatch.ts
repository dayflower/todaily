// Shared transport dispatch table (SPEC#storage).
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
  DailyTask,
  NewTodoItem,
  TodoItem,
  WikiPage,
} from "../client/domain/types";
import type { AppSettings } from "../client/store/types";
import type { SettingsApi } from "./settings";
import { listCommands, runCommand } from "./store/commandService";
import type { TodoService } from "./store/service";

// Where the store's data lives. The two transports that have a single backend
// (Electron `ipc`, Node `fs`) report "fs"; the Node S3 backend reports "s3",
// which gates the two behaviors the multi-instance (S3) mode drops: the
// wiki-scanning half of tag search, and passing a (now meaningless) local vault
// path to slash commands.
export type StorageMode = "fs" | "s3";

// What a dispatch handler needs: the authoritative service, the settings store,
// and the storage mode. `settings` is typed against the SettingsApi interface so
// the Node server can pass its environment-variable-backed implementation.
export interface DispatchContext {
  service: TodoService;
  settings: SettingsApi;
  storageMode: StorageMode;
}

type Handler = (ctx: DispatchContext, args: unknown[]) => unknown;

// Settings the renderer may patch via `todaily:update-settings` — renderer-owned
// UI preferences only. The filesystem paths (`vaultRoot` / `commandsDir`) are
// deliberately excluded: they are set solely through the transport-specific
// folder-picker channels (`set-vault-root` / `set-commands-dir`), so a
// compromised renderer can't repoint storage or redirect slash-command lookup at
// an attacker-controlled directory — which would turn `command-run` into an
// arbitrary-executable pivot.
const RENDERER_SETTINGS_KEYS: ReadonlySet<keyof AppSettings> = new Set([
  "enterToSend",
  "sendKeys",
  "newlineKeys",
  "replySendKeys",
  "replyNewlineKeys",
  "hintBar",
  "spellCheck",
  "windowBounds",
  "windowMaximized",
  "theme",
  "todoSplit",
  "dailySplit",
]);

// Keep only renderer-owned keys from an incoming settings patch (drops
// `vaultRoot` / `commandsDir` and any unknown key).
function pickRendererSettings(
  patch: Partial<AppSettings>,
): Partial<AppSettings> {
  const out: Partial<AppSettings> = {};
  for (const key of Object.keys(patch) as (keyof AppSettings)[]) {
    if (RENDERER_SETTINGS_KEYS.has(key)) {
      (out as Record<string, unknown>)[key] = patch[key];
    }
  }
  return out;
}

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
    service.create(input as NewTodoItem),
  "todaily:update": ({ service }, [id, patch]) =>
    service.update(id as string, patch as Partial<TodoItem>),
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
  "todaily:log-set-important": ({ service }, [id, important]) =>
    service.setLogImportant(id as string, important as boolean),
  "todaily:log-reply-set-important": (
    { service },
    [parentId, replyId, important],
  ) =>
    service.setLogReplyImportant(
      parentId as string,
      replyId as string,
      important as boolean,
    ),
  "todaily:log-reply-append": ({ service }, [parentId, body]) =>
    service.appendLogReply(parentId as string, body as string),
  "todaily:log-reply-edit": ({ service }, [parentId, replyId, body]) =>
    service.editLogReply(parentId as string, replyId as string, body as string),
  "todaily:log-reply-remove": ({ service }, [parentId, replyId]) =>
    service.removeLogReply(parentId as string, replyId as string),

  // DailyTasks (right-pane Daily tasks list).
  "todaily:daily-tasks-list": ({ service }) => service.listDailyTasks(),
  "todaily:daily-task-get": ({ service }, [id]) =>
    service.getDailyTask(id as string),
  "todaily:daily-tasks-add": ({ service }, [titles]) =>
    service.addDailyTasks(titles as string[]),
  "todaily:daily-task-update": ({ service }, [id, patch]) =>
    service.updateDailyTask(id as string, patch as Partial<DailyTask>),
  "todaily:daily-task-remove": ({ service }, [id]) =>
    service.removeDailyTask(id as string),
  "todaily:daily-task-promote": ({ service }, [id]) =>
    service.promoteDailyTask(id as string),
  "todaily:daily-tasks-reorder": ({ service }, [orderedIds]) =>
    service.reorderDailyTasks(orderedIds as string[]),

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
    settings.update(pickRendererSettings(patch as Partial<AppSettings>)),

  // Slash commands (SPEC#commands). The directory + vault root are resolved from
  // settings per call, so changing the directory needs no restart.
  "todaily:commands-list": async ({ settings }) => {
    const { commandsDir } = await settings.load();
    return listCommands(commandsDir);
  },
  "todaily:command-run": async ({ settings, storageMode }, [name, args]) => {
    const { commandsDir, vaultRoot } = await settings.load();
    // In S3 mode the vault is an object store, so a local TODAILY_VAULT_ROOT path
    // is meaningless — withhold it; only JSON-action commands are supported then.
    const cmdVaultRoot = storageMode === "s3" ? null : vaultRoot;
    return runCommand(
      commandsDir,
      cmdVaultRoot,
      name as string,
      args as string[],
    );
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

  // Cross-cutting tag search + index (SPEC#tags). In S3 mode the wiki file scan
  // is dropped (it would GET every wiki object per query); the in-memory matches
  // — active items, the day's daily tasks + logs — are kept.
  "todaily:search-tag": ({ service, storageMode }, [tag]) =>
    service.searchTag(tag as string, { includeWiki: storageMode !== "s3" }),
  "todaily:list-tags": ({ service, storageMode }) =>
    service.listTags({ includeWiki: storageMode !== "s3" }),
};
