// Build-time store selection (SPEC §4.3). A `define`d constant picks the impl;
// no runtime branching cost. The Electron build bakes in `ipc` (the real,
// persisted store behind the preload bridge); `local` is the spec'd-out
// localStorage demo, and `memory` is the in-memory store used by tests/dev and
// the fallback under runners without the define (e.g. vitest). Keeping this
// indirection is the whole point — App.tsx imports `store`, never a concrete class.

import { IpcStore } from "./ipcStore";
import { LocalStore } from "./localStore";
import { MemoryStore } from "./memoryStore";
import type { TodoClient } from "./types";

export type { Item, ItemEvent, NewItem, TodoClient, TodoStore } from "./types";

// `import.meta.env.TODAILY_STORAGE` is a build-time `define`
// (electron.vite.config.ts). Vite always provides `import.meta.env`, but guard
// the access anyway so the module stays import-safe under runners where the
// define isn't applied (e.g. vitest), where it falls back to `memory`.
const MODE =
  (typeof import.meta.env !== "undefined"
    ? import.meta.env.TODAILY_STORAGE
    : undefined) ?? "memory";

export function selectStore(): TodoClient {
  switch (MODE) {
    case "ipc":
      return new IpcStore();
    case "local":
      return new LocalStore();
    default:
      return new MemoryStore();
  }
}

export const store: TodoClient = selectStore();
