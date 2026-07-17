// The `window.todaily` surface (SPEC#storage) — the single, typed, whitelisted seam
// the preload exposes via contextBridge. Defined here as pure TS (no electron,
// no DOM) so BOTH sides share one contract: the preload (electron/preload) types
// its bridge object against it, and the renderer's IpcStore consumes it. If the
// two ever drift, the type error surfaces at build time.
//
// The surface IS the renderer's `TodoClient` minus the pieces that don't cross
// IPC: the readonly capability flags (constants of each store implementation)
// and `subscribe` (whose underlying store-changed ping is the bridge-level
// `onStoreChanged` below). Deriving it keeps the two in lockstep — a method
// added to `TodoClient` is a type error here until the preload wires it.

import type { TodoClient } from "./types";

export interface TodailyBridge
  extends Omit<TodoClient, "hasFileSystem" | "pathsEditable" | "subscribe"> {
  // send channel (main → renderer): the re-sync ping after a main-initiated
  // mutation (SPEC#storage `todaily:store-changed`). IpcStore adapts it into
  // `TodoClient.subscribe`; the other subscriptions (`onFocusCapture` /
  // `onOpenSettings` / `onHistoryState`) carry over from TodoClient unchanged.
  onStoreChanged(cb: () => void): () => void;
}
