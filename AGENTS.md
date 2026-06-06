# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

**Todaily** — a single-user, local-first personal TODO app. Tasks live on two
orthogonal axes: **status** (Inbox → Active → Focus → Waiting → Done) and
**horizon** (Today / Week / Someday), shown through two interchangeable board
views (List / Kanban) plus a full-page detail view.

The target architecture is an **Electron desktop app**: the React renderer talks
to the Electron main process (which persists to a **JSON file**) through one
storage abstraction (`ipc` mode). An optional `localStorage` static demo
(`local` mode, GitHub Pages) is currently spec'd out. The full design is in
[notes/SPEC.md](notes/SPEC.md) (canonical); the migration rationale and the
main/preload/renderer split are in
[notes/PLAN-ELECTRON.ja.md](notes/PLAN-ELECTRON.ja.md). Read both before
non-trivial changes.

> Direction change: an earlier plan (a SQLite-backed bun server as primary, plus
> a REST `api` mode) has been **dropped** in favor of Electron + JSON. See
> PLAN-ELECTRON.ja.md.

> Current state (PLAN-ELECTRON Phases 1–3 done): the pure domain layer
> ([client/domain/](client/domain/)) and the `TodoStore` abstraction
> ([client/store/](client/store/)) exist; `App.tsx` talks only to `store`. The
> build is now **electron-vite** — `electron/main/` opens a `BrowserWindow` that
> loads the React renderer. The renderer still runs on the in-memory
> `MemoryStore` (seeded from [client/mock/](client/mock/)); the persisted main
> `service` + preload IPC bridge (`ipc` mode) are **not** wired up yet (Phases
> 4–5).

## Tech stack

- **Runtime / bundler:** Electron, built with `electron-vite` (three bundles:
  main / preload / renderer; the renderer keeps Vite HMR). Persistence to a JSON
  file in the main process — no SQLite — is planned (Phase 4). See
  PLAN-ELECTRON.ja.md. [Bun](https://bun.sh) remains the package manager and
  test runner (`bun install`, `bun test`) but no longer serves or bundles the
  app.
- **UI:** React 19, Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react`
  icons.
- **Drag & drop:** `@dnd-kit/*`.
- **Rich text:** Lexical (`@lexical/*`) Markdown editor —
  [client/components/MarkdownEditor.tsx](client/components/MarkdownEditor.tsx).
  Markdown round-trips, so stored content stays plain text.
- **Routing:** tiny hash router in [client/App.tsx](client/App.tsx) (`#/item/:id`)
  — chosen so the static GitHub Pages demo needs no server rewrites.
- **Lint / format:** Biome (`biome.json`) — double quotes, space indent,
  organize-imports on.

## Commands

```sh
bun install          # install dependencies
bun run dev          # electron-vite dev: Electron window + renderer HMR
bun run build        # electron-vite build → out/{main,preload,renderer}
bun run start        # electron-vite preview (run the built app)
bun run typecheck    # tsc --noEmit across tsconfig.node.json + tsconfig.web.json
bun test             # unit tests (bun:test)
bunx biome check     # lint + format check
bunx biome check --write   # apply lint/format fixes
```

- `TODAILY_STORAGE` selects the renderer store at build time (SPEC §4.3),
  baked in via `define` in `electron.vite.config.ts`. Currently defaults to
  `memory`; `ipc` (the persisted Electron store) and `local` (localStorage demo)
  slot in later (Phases 4–5).
- TypeScript is `noEmit`; the project is split into a Node config
  (`tsconfig.node.json`, Electron main/preload + the vite config) and a Web
  config (`tsconfig.web.json`, the renderer), with `tsconfig.json` referencing
  both.

## Layout

```
client/                # renderer (Vite root)
  App.tsx              # root: state, mutators, hash routing
  components/          # List/Kanban views, DetailPage, pills, MarkdownEditor
  domain/              # pure-TS model + selectors + diffItem (events)
  store/               # TodoStore interface + MemoryStore/LocalStore + selectStore
  lib/hqid7.ts         # id generator: UUIDv7 → 23-char Base58. newString()
  mock/data.ts         # seed data (in-memory)
electron/
  main/index.ts        # Electron entry: BrowserWindow loads the renderer
  preload/index.ts     # preload bridge (empty until Phase 5)
electron.vite.config.ts  # main/preload/renderer build config
notes/SPEC.md          # canonical spec — start here
```

## Conventions

- **All code, comments, and docs in English** (UI language is English too;
  user-typed task content is whatever the user types).
- IDs are generated client-side with `newString()` from `client/lib/hqid7.ts`.
- `App.tsx` should be the only place that owns mutation logic; once the store
  exists it must talk only to `store` (never `fetch`/`localStorage` directly).
- Match the surrounding code's style; run Biome before considering work done.

## Git workflow

- Commit directly to `main`; no per-change feature branches.
