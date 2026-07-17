// Shared transport dispatch table (SPEC#storage).
//
// One "channel name → entry" table that BOTH transports iterate: the Electron
// IPC layer (electron/main/ipc.ts) and the Node HTTP server (server/app.ts). It
// is generated from the single method → channel map (client/store/channels.ts):
// every bare `TodoService` method becomes a typed pass-through row, and only the
// handful of channels with real logic (settings, slash commands, the tag-search
// wiki gate) or transport metadata (re-sync / notification, see `ChannelEntry`)
// carry handwritten entries. A new verb is one map row + a service method and
// both transports pick it up — no drift between IPC and HTTP.
//
// Electron-free on purpose: this is imported by the Node-server build, which
// must not pull `electron`. The only channels not here are the two folder
// pickers, whose behavior diverges by transport (a native dialog vs a read-only
// no-op) — each transport registers those itself (see PATH_SETTER_CHANNELS).

import {
  CHANNELS,
  type InvokeMethod,
  PATH_SETTER_METHODS,
  type PathSetterMethod,
} from "../client/store/channels";
import type { AppSettings, ExportSummary } from "../client/store/types";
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

// One dispatch-table entry: the handler plus the transport metadata that used to
// live in hand-kept channel sets on each transport (where a rename could
// silently desynchronize them).
export interface ChannelEntry {
  handler: Handler;
  // Re-sync semantics for push-capable transports (SPEC#storage): after the
  // handler resolves, the Electron IPC layer broadcasts `todaily:store-changed`
  // so every renderer re-syncs — "always" unconditionally, "if-truthy" only when
  // the result is truthy (an undo with nothing to undo must not force a
  // refetch). The HTTP transport has no push and ignores this; its HttpStore
  // notifies its own subscribers client-side instead.
  resync?: "always" | "if-truthy";
  // Optional OS-notification text derived from the handler's result, shown by
  // transports with native notifications (Electron). Null = nothing to show.
  notice?: (result: unknown) => string | null;
}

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

// The entries that carry more than a bare pass-through — handlers with real
// logic (settings access, slash-command resolution, the S3-mode tag-search
// gate) and/or transport metadata (the main-initiated mutations' re-sync /
// notification behavior). Everything else in the map becomes `{ handler:
// svc(method) }` below.
const custom = {
  // End-of-day pipeline (SPEC#timeline): bare service calls, but main-initiated
  // mutations — push transports re-sync every renderer afterwards, and EOD posts
  // an OS notification summarizing the export. The HTTP transport ignores the
  // metadata (no push; the renderer re-fetches after the call).
  endOfDay: {
    handler: svc("endOfDay"),
    resync: "always",
    notice: (result) => {
      const summary = result as ExportSummary | null;
      return summary
        ? `Exported the day's log; archived ${summary.archivedCount} item(s).`
        : null;
    },
  },
  undoEndOfDay: { handler: svc("undoEndOfDay"), resync: "if-truthy" },
  restore: { handler: svc("restore"), resync: "always" },

  // Settings (the read + renderer-owned preference patch; the path setters are
  // transport-specific, see the header).
  getSettings: { handler: ({ settings }) => settings.load() },
  updateSettings: {
    handler: ({ settings }, [patch]) =>
      settings.update(pickRendererSettings(patch as Partial<AppSettings>)),
  },

  // Slash commands (SPEC#commands). The directory + vault root are resolved from
  // settings per call, so changing the directory needs no restart.
  listCommands: {
    handler: async ({ settings }) => {
      const { commandsDir } = await settings.load();
      return listCommands(commandsDir);
    },
  },
  runCommand: {
    handler: async ({ settings, storageMode }, [name, args]) => {
      const { commandsDir, vaultRoot } = await settings.load();
      // In S3 mode the vault is an object store, so a local TODAILY_VAULT_ROOT
      // path is meaningless — withhold it; only JSON-action commands are
      // supported then.
      const cmdVaultRoot = storageMode === "s3" ? null : vaultRoot;
      return runCommand(
        commandsDir,
        cmdVaultRoot,
        name as string,
        args as string[],
      );
    },
  },

  // Cross-cutting tag search + index (SPEC#tags). In S3 mode the wiki file scan
  // is dropped (it would GET every wiki object per query); the in-memory matches
  // — active items, the day's daily tasks + logs — are kept.
  searchTag: {
    handler: ({ service, storageMode }, [tag]) =>
      service.searchTag(tag as string, { includeWiki: storageMode !== "s3" }),
  },
  listTags: {
    handler: ({ service, storageMode }) =>
      service.listTags({ includeWiki: storageMode !== "s3" }),
  },
} satisfies Partial<Record<InvokeMethod, ChannelEntry>>;

// The folder pickers never enter the table (transport-specific, see the header).
const EXCLUDED: ReadonlySet<InvokeMethod> = new Set(PATH_SETTER_METHODS);

type CustomMethod = keyof typeof custom;
type PassthroughMethod = Exclude<InvokeMethod, CustomMethod | PathSetterMethod>;

// Every environment-neutral channel, keyed by channel name.
export const dispatch: Record<string, ChannelEntry> = Object.fromEntries(
  (Object.keys(CHANNELS) as InvokeMethod[])
    .filter((method) => !EXCLUDED.has(method))
    .map((method): [string, ChannelEntry] => [
      CHANNELS[method],
      method in custom
        ? custom[method as CustomMethod]
        : // The filter above leaves exactly the pass-through methods; `svc`'s
          // constraint verifies each one exists on TodoService.
          { handler: svc(method as PassthroughMethod) },
    ]),
);
