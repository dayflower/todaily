// Preload bridge — intentionally empty in Phase 3.
//
// contextIsolation + sandbox are on (see electron/main/index.ts), so this is the
// only place a `window.todaily` surface can be exposed. That typed,
// channel-whitelisted bridge (contextBridge.exposeInMainWorld) arrives in
// Phase 5; for now the renderer still talks to the in-memory store directly.

export {};
