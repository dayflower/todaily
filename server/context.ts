// Build the dispatch context for the Node local server from environment
// variables (notes/MULTI-TARGET.ja.md phase A). Reuses the Electron-free
// persistence services unchanged; only the configuration source differs (env
// vars instead of app.getPath + a folder picker).
//
//   TODAILY_DATA_DIR      where data.json + settings.json live (default ./.todaily-data)
//   TODAILY_VAULT_ROOT    the Markdown file tree root        (default <dataDir>/vault)
//   TODAILY_COMMANDS_DIR  slash-command scripts directory    (default unset = off)

import { join, resolve } from "node:path";
import type { DispatchContext } from "../electron/main/dispatch";
import { FsBlobs } from "../electron/main/store/blobs";
import { FileStore } from "../electron/main/store/fileStore";
import { TodoService } from "../electron/main/store/service";
import { Vault } from "../electron/main/store/vault";
import { EnvSettings } from "./envSettings";

export async function createContext(): Promise<DispatchContext> {
  const dataDir = resolve(process.env.TODAILY_DATA_DIR ?? ".todaily-data");
  const vaultRoot = resolve(
    process.env.TODAILY_VAULT_ROOT ?? join(dataDir, "vault"),
  );
  const commandsDir = process.env.TODAILY_COMMANDS_DIR
    ? resolve(process.env.TODAILY_COMMANDS_DIR)
    : null;

  // The env paths are authoritative and re-applied on every load, so the
  // persisted defaults leave them null rather than baking in a path that would
  // read as stale if an env var later changes.
  const settings = new EnvSettings(
    join(dataDir, "settings.json"),
    vaultRoot,
    commandsDir,
    { vaultRoot: null, enterToSend: true, hintBar: true },
  );

  // The JSON blob (data.json under dataDir) and the Markdown file tree (vault
  // keys → files under vaultRoot) are separate `Blobs` roots.
  const dataBlobs = new FsBlobs(dataDir);
  const vaultBlobs = new FsBlobs(vaultRoot);
  const fileStore = new FileStore(dataBlobs, "data.json");
  const vault = new Vault();
  const service = await TodoService.open(fileStore, vault, vaultBlobs);

  console.log(
    `[todaily] http server store ready (${(await service.list()).length} items); vault ${vaultBlobs.label}`,
  );

  return { service, settings };
}
