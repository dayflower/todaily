// Shared transport dispatch table (SPEC#storage).
//
// One "channel name → handler" table that BOTH transports iterate: the Electron
// IPC layer (electron/main/ipc.ts) and the Node HTTP server (server/app.ts). It
// is generated from the single method → channel map (client/store/channels.ts):
// every bare `TodoService` method becomes a typed pass-through row, and only the
// handful of channels with real logic (settings, slash commands, the tag-search
// wiki gate) carry handwritten handlers. A new verb is one map row + a service
// method and both transports pick it up — no drift between IPC and HTTP.
//
// Electron-free on purpose: this is imported by the Node-server build, which must
// not pull `electron`. The few channels whose behavior diverges by transport
// (the folder pickers, store-changed broadcasts, the EOD notification) are NOT
// here — each transport registers those itself (see PATH_SETTER_CHANNELS).

import {
  CHANNELS,
  type InvokeMethod,
  PATH_SETTER_METHODS,
  type PathSetterMethod,
} from "../client/store/channels";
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

// A bare pass-through: the channel's wire args are exactly the service method's
// parameters. `M` is constrained to methods present on BOTH the channel map and
// TodoService, so a rename on either side is a type error here. The args arrive
// untyped from the wire (`unknown[]`), hence the single spread cast — the same
// trust boundary the per-channel `as` casts used to mark, in one place.
function svc<M extends InvokeMethod & keyof TodoService>(method: M): Handler {
  return ({ service }, args) =>
    (service[method] as (...a: unknown[]) => unknown)(...args);
}

// The channels whose handlers have real logic — settings access, slash-command
// resolution, the S3-mode tag-search gate. Everything else in the map becomes a
// `svc(method)` pass-through below. `end-of-day` / `undo-end-of-day` / `restore`
// are bare service calls here; the IPC transport wraps them with a store-changed
// broadcast (and EOD with a notification), the HTTP transport relies on the
// renderer re-fetching after the call (no push).
const custom = {
  // Settings (the read + renderer-owned preference patch; the path setters are
  // transport-specific, see the header).
  getSettings: ({ settings }) => settings.load(),
  updateSettings: ({ settings }, [patch]) =>
    settings.update(pickRendererSettings(patch as Partial<AppSettings>)),

  // Slash commands (SPEC#commands). The directory + vault root are resolved from
  // settings per call, so changing the directory needs no restart.
  listCommands: async ({ settings }) => {
    const { commandsDir } = await settings.load();
    return listCommands(commandsDir);
  },
  runCommand: async ({ settings, storageMode }, [name, args]) => {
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

  // Cross-cutting tag search + index (SPEC#tags). In S3 mode the wiki file scan
  // is dropped (it would GET every wiki object per query); the in-memory matches
  // — active items, the day's daily tasks + logs — are kept.
  searchTag: ({ service, storageMode }, [tag]) =>
    service.searchTag(tag as string, { includeWiki: storageMode !== "s3" }),
  listTags: ({ service, storageMode }) =>
    service.listTags({ includeWiki: storageMode !== "s3" }),
} satisfies Partial<Record<InvokeMethod, Handler>>;

// The folder pickers never enter the table (transport-specific, see the header).
const EXCLUDED: ReadonlySet<InvokeMethod> = new Set(PATH_SETTER_METHODS);

type CustomMethod = keyof typeof custom;
type PassthroughMethod = Exclude<InvokeMethod, CustomMethod | PathSetterMethod>;

// Every environment-neutral channel, keyed by channel name.
export const dispatch: Record<string, Handler> = Object.fromEntries(
  (Object.keys(CHANNELS) as InvokeMethod[])
    .filter((method) => !EXCLUDED.has(method))
    .map((method): [string, Handler] => [
      CHANNELS[method],
      method in custom
        ? custom[method as CustomMethod]
        : // The filter above leaves exactly the pass-through methods; `svc`'s
          // constraint verifies each one exists on TodoService.
          svc(method as PassthroughMethod),
    ]),
);
