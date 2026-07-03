# AGENTS.md

Guidance for AI coding agents working in this repository.

**Todaily** is a single-user, local-first personal TODO app with a built-in Timeline, shipped as an Electron desktop app. Before any non-trivial change, read [notes/SPEC.md](notes/SPEC.md) — it holds the model and the invariants (the *why*) that the code alone doesn't make obvious. Use the vocabulary in [notes/GLOSSARY.md](notes/GLOSSARY.md) when writing code and docs. For field lists, signatures, and UI detail the code itself is the source of truth.

## Commands

```sh
npm install          # install dependencies
npm run dev          # electron-vite dev: Electron window + renderer HMR
npm run build        # electron-vite build → out/{main,preload,renderer}
npm run start        # electron-vite preview (run the built app)
npm run typecheck    # tsc --noEmit across tsconfig.node.json + tsconfig.web.json
npm test             # unit tests (vitest)
npm run lint         # biome check: lint + format (lint:fix applies fixes)
npm run lint:tw      # Tailwind CSS lint (@dayflower/tw-lint, drives the TW language server)
npm run lint:all     # biome check + tw-lint together
```

## Tech stack

- **Electron**, built with **electron-vite** — three bundles (main / preload / renderer); the renderer keeps Vite HMR.
- **npm** + **vitest**. Bun is not used. `.npmrc` sets `legacy-peer-deps=true` (electron-vite@5's peer range doesn't yet list vite@8).
- **React 19**, **Tailwind v4** (`@tailwindcss/vite`), **lucide-react** icons, **@dnd-kit** for drag & drop.
- **Lexical** Markdown editor, vendored under `client/lib/lexical-markdown/` so it can be patched in place (see its `VENDOR.md`).
- **Biome** (`biome.json`): double quotes, space indent, organize-imports on.
- TypeScript is `noEmit`, split into `tsconfig.node.json` (Electron main/preload + the vite config) and `tsconfig.web.json` (renderer).
- Persistence is a JSON file plus a Markdown file tree in the main process — no SQLite, no HTTP server (`SPEC#persistence`).

## Repo map

```
client/              # React renderer (Vite root)
  domain/            # pure TS: model + selectors + milestone/timeline/parse logic
                     #   + Markdown codecs — imported by renderer AND backend
  store/             # storage abstraction (TodoStore/TodoClient) + ipc/http/memory/local impls
  components/        # views, panes, pills, MarkdownEditor
  hooks/             # data, routing, keyboard hooks
  lexical-*/         # Todaily editor extensions ([[wikilink]], #hashtag)
  lib/               # hqid7 ids, the vendored Lexical editor, helpers
backend/             # Electron-free backend, shared by Electron main and the Node server
  store/             # persistence services, the JSON store, vault + Markdown file IO,
                     #   Blobs/ObjectStore seams
  export/dailyLog.ts # daily-log Markdown export (end-of-day)
  settings.ts        # settings persistence + the SettingsApi the dispatch table needs
  dispatch.ts        # environment-neutral channel table — IPC and HTTP both dispatch through it
electron/
  main/index.ts      # boot: wires FsBlobs + SettingsStore + TodoService, then ipc
  main/ipc.ts        # todaily:* IPC handlers → backend dispatch / service
  main/integrations/ # tray, global hotkey, notifications
  preload/           # contextBridge → the whitelisted window.todaily bridge
server/              # Node local HTTP server target — embeds the same backend/
notes/SPEC.md        # canonical design — start here
```

`TODAILY_STORAGE` (a build-time `define` in `electron.vite.config.ts`) selects the renderer store: `ipc` (default), `memory` (the vitest fallback), or `local` (the demo, not currently built). See `SPEC#storage`.

## Conventions

- **All code, comments, and docs in English** (the UI is English too; user-typed content is whatever the user types).
- `App.tsx` owns all mutation logic and talks only to `store` — never `fetch` / `localStorage` / `ipcRenderer` directly.
- IDs are minted client-side with `newString()` from `client/lib/hqid7.ts`.
- `client/domain/` is pure TS (no React / DOM / Node) so main and renderer share it.
- Code comments cite the spec as `SPEC#anchor` (e.g. `SPEC#persistence`).
- Match the surrounding code's style; run `npm run lint` (biome) — and `npm run lint:tw` for Tailwind changes — before considering work done.

## Git workflow

- Commit directly to `main`; no per-change feature branches.
- **Commit messages are a single line** — a Conventional-Commit-style subject only (no `()` scope, no body paragraphs). Trailers like `Co-Authored-By:` are fine.
