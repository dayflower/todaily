// Shared boot wiring for the two service entry points — Electron main
// (electron/main/index.ts) and the Node local server (server/context.ts).
//
// Both boot the same way: load settings, bind the date-folder layout into a
// `Vault` (once per launch, SPEC#persistence), wrap the data blob in a
// `FileStore`, and open the `TodoService`. Only the configuration source (app
// paths + dialogs vs env vars) and the `Blobs` backends differ, so those stay
// in the entries and the common sequence lives here — keeping the settings
// defaults and the open order from drifting apart.

import { resolveSplit } from "../client/lib/splitGranularity";
import type { AppSettings } from "../client/store/types";
import type { Blobs } from "./store/blobs";
import { FileStore } from "./store/fileStore";
import { TodoService } from "./store/service";
import { Vault } from "./store/vault";

// Settings defaults shared by both entry points. `vaultRoot` is the one
// entry-specific field (Electron defaults it under userData; the server's env
// paths are authoritative and leave it null), so each caller spreads it on top.
export const DEFAULT_SETTINGS: Omit<AppSettings, "vaultRoot"> = {
  enterToSend: true,
  hintBar: true,
  theme: "amber",
  todoSplit: "month",
  dailySplit: "month",
};

// Open the authoritative TodoService over the given blob roots, with the
// date-folder layout resolved from the loaded settings. `debounceMs` overrides
// the FileStore's write debounce (the server tunes it per backend); omit for
// the default.
export async function openTodoService(opts: {
  dataBlobs: Blobs;
  vaultBlobs: Blobs;
  settings: AppSettings;
  debounceMs?: number;
}): Promise<TodoService> {
  const fileStore =
    opts.debounceMs === undefined
      ? new FileStore(opts.dataBlobs, "data.json")
      : new FileStore(opts.dataBlobs, "data.json", opts.debounceMs);
  const vault = new Vault({
    todo: resolveSplit(opts.settings.todoSplit),
    daily: resolveSplit(opts.settings.dailySplit),
  });
  return TodoService.open(fileStore, vault, opts.vaultBlobs);
}
