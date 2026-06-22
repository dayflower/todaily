/// <reference types="vite/client" />

// Build-time storage selector, injected via `define` in electron.vite.config.ts
// (SPEC#storage). Read through the guard in client/store/index.ts.
interface ImportMetaEnv {
  readonly TODAILY_STORAGE?: "memory" | "local" | "ipc" | "http";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
