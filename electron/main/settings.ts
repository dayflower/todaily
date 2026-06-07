// User settings persistence (PLAN-FILE-STORAGE Phase 5.1).
//
// A tiny `settings.json` under `userData`, kept separate from the data blob
// (`data.json`) so a settings change never rewrites the working set. The only
// setting so far is `vaultRoot` (the Markdown file tree's root). Changing it does
// NOT move existing files and takes effect on the next launch — the live
// `Vault` / `TodoService` are resolved once at boot (documented first cut).

import { readFile } from "node:fs/promises";
import type { AppSettings } from "../../client/store/types";
import { atomicWrite } from "./store/atomicWrite";

export class SettingsStore {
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
    const next: AppSettings = { ...(await this.load()), vaultRoot: root };
    await atomicWrite(this.path, JSON.stringify(next, null, 2));
    return next;
  }
}
