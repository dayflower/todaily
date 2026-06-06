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

> Current state (PLAN-ELECTRON Phases 1–4 done): the pure domain layer
> ([client/domain/](client/domain/)) and the `TodoStore` abstraction
> ([client/store/](client/store/)) exist; `App.tsx` talks only to `store`. The
> build is now **electron-vite** — `electron/main/` opens a `BrowserWindow` that
> loads the React renderer. The authoritative, persisted `TodoService` +
> `FileStore` ([electron/main/store/](electron/main/store/)) now boot in the main
> process and own `userData/data.json` (atomic, debounced writes; shared
> `diffItem` event log; single-level parent guard; `archiveDone`). The renderer
> still runs on the in-memory `MemoryStore` (seeded from
> [client/mock/](client/mock/)); the preload IPC bridge + `IpcStore` that connect
> the renderer to the service (`ipc` mode) are **not** wired up yet (Phase 5).

## Tech stack

- **Runtime / bundler:** Electron, built with `electron-vite` (three bundles:
  main / preload / renderer; the renderer keeps Vite HMR). Persistence is a JSON
  file in the main process (`userData/data.json`, atomic + debounced) — no
  SQLite. See PLAN-ELECTRON.ja.md.
- **Package manager / tests:** npm (`package-lock.json`) and `vitest`
  (`npm test`). Bun is no longer used. `.npmrc` sets `legacy-peer-deps=true`
  because electron-vite@5's peer range doesn't yet list vite@8.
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
npm install          # install dependencies
npm run dev          # electron-vite dev: Electron window + renderer HMR
npm run build        # electron-vite build → out/{main,preload,renderer}
npm run start        # electron-vite preview (run the built app)
npm run typecheck    # tsc --noEmit across tsconfig.node.json + tsconfig.web.json
npm test             # unit tests (vitest)
npx biome check      # lint + format check
npx biome check --write    # apply lint/format fixes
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
  main/index.ts        # Electron entry: boots TodoService, BrowserWindow loads renderer
  main/store/          # FileStore (atomic+debounced JSON) + TodoService (authoritative store)
  preload/index.ts     # preload bridge (empty until Phase 5)
electron.vite.config.ts  # main/preload/renderer build config
vitest.config.ts       # unit-test config (node env, client/** + electron/** *.test.ts)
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
