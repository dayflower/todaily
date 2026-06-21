// The vault-independent core of the store (Phase 4 #6): every in-memory mutation
// over the day's working set (items, the unified activity log, meetings, daily
// notes, the working-day session, and the undo snapshot). It depends only on the
// shared `StoreState` + the injected `persist` — no filesystem — so it is the
// part that can be unit-tested without a vault or fs mocks.
//
// The mutation logic itself now lives in the shared core
// (client/domain/storeCore.ts), which the renderer's in-memory store
// (client/store/memoryStore.ts) also builds on — so "same behavior in every
// mode" holds by construction, not by two hand-kept copies. `ItemService` is the
// main process's handle on that core; the vault file tree, end-of-day pipeline,
// and Wiki page IO live in FileTreeService / PipelineService, which TodoService
// composes alongside it.

import { StoreCore } from "../../../client/domain/storeCore";

export class ItemService extends StoreCore {}
