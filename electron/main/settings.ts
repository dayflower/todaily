// User settings persistence.
//
// A tiny `settings.json` under `userData`, kept separate from the data blob
// (`data.json`) so a settings change never rewrites the working set. The only
// setting so far is `vaultRoot` (the Markdown file tree's root). Changing it does
// NOT move existing files and takes effect on the next launch — the live
// `Vault` / `TodoService` are resolved once at boot (documented first cut).

import { readFile } from "node:fs/promises";
import type { AppSettings } from "../../client/store/types";
import { atomicWrite } from "./store/atomicWrite";

// The settings surface the dispatch table depends on, factored out so the
// Node-server build can swap in an environment-variable-backed implementation
// (server/envSettings.ts) without pulling the file-backed SettingsStore.
export interface SettingsApi {
  load(): Promise<AppSettings>;
  update(patch: Partial<AppSettings>): Promise<AppSettings>;
  setVaultRoot(root: string): Promise<AppSettings>;
}

export class SettingsStore implements SettingsApi {
  constructor(
    private readonly path: string,
    private readonly defaults: AppSettings,
  ) {}

  // Load settings, falling back to defaults for a missing file or any missing
  // field. A malformed file is a hard error (surface it, don't silently reset).
  async load(): Promise<AppSettings> {
    let raw: string;
    try {
      raw = await readFile(this.path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return { ...this.defaults };
      }
      throw err;
    }
    return { ...this.defaults, ...(JSON.parse(raw) as Partial<AppSettings>) };
  }

  // Persist a new vault root, returning the updated settings.
  async setVaultRoot(root: string): Promise<AppSettings> {
    return this.update({ vaultRoot: root });
  }

  // Persist a partial patch over the current settings, returning the merged
  // result. The generic writer behind the renderer-owned preferences (e.g.
  // `enterToSend`); `setVaultRoot` is just a typed shorthand for it.
  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    const next: AppSettings = { ...(await this.load()), ...patch };
    await atomicWrite(this.path, JSON.stringify(next, null, 2));
    return next;
  }
}
