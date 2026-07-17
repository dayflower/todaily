// LocalStore — localStorage-backed demo store (SPEC#storage).
//
// The GitHub Pages demo: a working SPA with no server, no vault, no Electron. It
// is `InMemoryClientBase` plus localStorage persistence — the same shared pure
// core (client/domain/storeCore.ts) the Electron main process uses, so "same
// behavior in every mode" holds by construction. The only difference from
// MemoryStore is that `persist()` writes the day's working set (plus Wiki pages
// and settings) to a namespaced localStorage key instead of being a no-op; the
// constructor reloads that blob on startup, seeding from mock data on first run.
// Selected when `TODAILY_STORAGE=local` (client/store/index.ts).

import type { StoreState } from "../domain/storeCore";
import type { TodoItem, WikiPage } from "../domain/types";
import { clone } from "../domain/util";
import { seedItems } from "../mock/data";
import { InMemoryClientBase } from "./inMemoryClientBase";
import type { AppSettings } from "./types";

// Namespaced localStorage key for the whole demo blob. The `:v1` suffix lets a
// future schema change start fresh rather than choke on an old shape.
const STORAGE_KEY = "todaily:demo:v1";

// What we round-trip through localStorage. Mirrors the Electron JSON store's
// persisted set: the day's working streams + `sessionStartedAt` (derived from
// StoreState so a new field can't silently drift out of persistence), plus the
// Wiki pages (file-tree-backed in Electron, in-memory here) and the
// renderer-owned settings. `lastSessionDay` and `undoSnapshot` are deliberately
// excluded (StoreState marks them NOT persisted) — so a reload behaves like a
// relaunch.
interface PersistedBlob
  extends Omit<StoreState, "lastSessionDay" | "undoSnapshot"> {
  wikis: [string, WikiPage][];
  wikiUpdatedAt: [string, string][];
  settings: AppSettings;
}

// What `load()` recovers: the StoreState the base needs, plus the Wiki/settings
// side state the base holds but the StoreState doesn't carry.
interface LoadedBlob {
  state: StoreState;
  wikis: Map<string, WikiPage>;
  wikiUpdatedAt: Map<string, string>;
  settings: AppSettings;
}

export class LocalStore extends InMemoryClientBase {
  constructor() {
    // Resolve the initial state before `super()` (no `this` access allowed yet):
    // reload the blob, or seed a fresh state on first run / unreadable data.
    const loaded = LocalStore.load();
    super(
      loaded?.state ?? {
        items: clone(seedItems),
        logs: [],
        dailyTasks: [],
        notes: "",
        sessionStartedAt: null,
        lastSessionDay: null,
        undoSnapshot: null,
      },
    );
    if (loaded) {
      this.wikis = loaded.wikis;
      this.wikiUpdatedAt = loaded.wikiUpdatedAt;
      this.settings = loaded.settings;
    } else {
      // First run (nothing stored / unreadable): write the seed through so a
      // reload reads back the same demo content.
      this.persist();
    }
  }

  // --- localStorage persistence --------------------------------------------

  // Read + rehydrate the blob. Returns null when there's nothing stored or the
  // blob is unreadable (corrupt / older schema) — the caller then seeds. The
  // session-only StoreState fields reset to null, matching a relaunch. Static so
  // it can run in the constructor before `super()`.
  private static load(): LoadedBlob | null {
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (err) {
      console.warn("LocalStore: failed to read localStorage", err);
      return null;
    }
    if (raw === null) return null;
    try {
      const blob = JSON.parse(raw) as PersistedBlob;
      return {
        state: {
          items: blob.items ?? [],
          logs: blob.logs ?? [],
          dailyTasks: blob.dailyTasks ?? [],
          notes: blob.notes ?? "",
          sessionStartedAt: blob.sessionStartedAt ?? null,
          lastSessionDay: null,
          undoSnapshot: null,
        },
        wikis: new Map(blob.wikis ?? []),
        wikiUpdatedAt: new Map(blob.wikiUpdatedAt ?? []),
        settings: { ...blob.settings, vaultRoot: null },
      };
    } catch (err) {
      console.warn("LocalStore: ignoring unreadable saved data", err);
      return null;
    }
  }

  // Flush the persisted set. Overrides the base no-op, so every shared mutation
  // (via the core's persist) and every Wiki/settings mutation re-saves through
  // here. A write failure (quota / private mode) is logged but never thrown —
  // the in-memory store keeps working.
  protected override persist(): void {
    const blob: PersistedBlob = {
      items: this.state.items,
      logs: this.state.logs,
      dailyTasks: this.state.dailyTasks,
      notes: this.state.notes,
      sessionStartedAt: this.state.sessionStartedAt,
      wikis: [...this.wikis],
      wikiUpdatedAt: [...this.wikiUpdatedAt],
      settings: this.settings,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(blob));
    } catch (err) {
      console.warn("LocalStore: failed to persist to localStorage", err);
    }
  }

  // No vault to restore from in the demo.
  async restore(_id: string): Promise<TodoItem> {
    throw new Error("LocalStore.restore: no vault in the demo");
  }
}
