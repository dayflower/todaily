// Build-time store selection (SPEC §4.3). A `define`d constant picks the impl;
// no runtime branching cost. Phase 2 ships only the in-memory store, so the
// default is `memory`; `ipc` (Electron) and `local` (localStorage demo) slot in
// here later with zero renderer changes. Keeping this indirection is the whole
// point — App.tsx imports `store`, never a concrete class.

import { LocalStore } from "./localStore";
import { MemoryStore } from "./memoryStore";
import type { TodoStore } from "./types";

export type { Item, ItemEvent, NewItem, TodoStore } from "./types";

// `import.meta.env.TODAILY_STORAGE` is a build-time `define`
// (electron.vite.config.ts). Vite always provides `import.meta.env`, but guard
// the access anyway so the module stays import-safe under runners where the
// define isn't applied (e.g. vitest).
const MODE =
  (typeof import.meta.env !== "undefined"
    ? import.meta.env.TODAILY_STORAGE
    : undefined) ?? "memory";

export function selectStore(): TodoStore {
  switch (MODE) {
    case "local":
      return new LocalStore();
    default:
      return new MemoryStore();
  }
}

export const store: TodoStore = selectStore();
