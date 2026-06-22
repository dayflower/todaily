// Environment-variable-backed settings for the Node local server
// (notes/MULTI-TARGET.ja.md phase A).
//
// The desktop app picks the vault / commands folders with a native dialog; the
// server has none, so those two paths come from environment variables instead and
// are read-only in Settings. Everything else (composer keys, hint bar, …) is a
// renderer-owned preference that still persists, so this wraps a real
// file-backed SettingsStore for those and just overrides the two paths on read.

import type { AppSettings } from "../client/store/types";
import type { SettingsApi } from "../electron/main/settings";
import { SettingsStore } from "../electron/main/settings";

export class EnvSettings implements SettingsApi {
  private readonly inner: SettingsStore;

  constructor(
    settingsPath: string,
    private readonly vaultRoot: string,
    private readonly commandsDir: string | null,
    defaults: AppSettings,
  ) {
    this.inner = new SettingsStore(settingsPath, defaults);
  }

  // Load the persisted preferences, then force the two env-controlled paths so
  // the UI shows (read-only) exactly what the server is using.
  async load(): Promise<AppSettings> {
    const loaded = await this.inner.load();
    return {
      ...loaded,
      vaultRoot: this.vaultRoot,
      commandsDir: this.commandsDir,
    };
  }

  // Persist a renderer-owned preference patch, ignoring any attempt to change the
  // env-controlled paths (read-only here).
  async update(patch: Partial<AppSettings>): Promise<AppSettings> {
    const { vaultRoot: _v, commandsDir: _c, ...rest } = patch;
    await this.inner.update(rest);
    return this.load();
  }

  // No-op: the vault root is fixed by the environment (read-only in Settings).
  async setVaultRoot(): Promise<AppSettings> {
    return this.load();
  }
}
