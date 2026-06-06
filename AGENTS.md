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

> Current state: the code under [client/](client/) is a **throwaway UX
> prototype** with in-memory dummy data ([client/mock/](client/mock/)), still
> served by the old Bun setup. It defines the intended look and interactions.
> The storage abstraction (`client/store/`, `client/domain/` /`shared/`, and the
> `electron/main/` service) described in the spec does **not** exist yet.

## Tech stack

- **Runtime / bundler:** [Bun](https://bun.sh) (server, build, and package
  manager) in the current prototype. **Planned:** Electron app built with
  `electron-vite` (renderer keeps Vite HMR), persisting to a JSON file in the
  main process — no SQLite. See PLAN-ELECTRON.ja.md.
- **UI:** React 19, Tailwind CSS v4 (`bun-plugin-tailwind`), `lucide-react`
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
bun run dev          # hot-reloading dev server (server/index.ts)
bun run start        # production server (NODE_ENV=production)
bun run build        # static build to dist/ (build.ts)
bunx biome check     # lint + format check
bunx biome check --write   # apply lint/format fixes
```

- `bun run build` defaults to the server-less demo (`TODAILY_STORAGE=local`).
  Pass `TODAILY_STORAGE=api` for the server-backed client. (These reflect the
  current Bun prototype; the `api` mode and bun server are slated for removal in
  the Electron migration — see PLAN-ELECTRON.ja.md.)
- TypeScript is `noEmit`; Bun runs/bundles `.ts`/`.tsx` directly.

## Layout

```
client/
  App.tsx              # root: state, mutators, hash routing
  components/          # List/Kanban views, DetailPage, pills, MarkdownEditor
  lib/hqid7.ts         # id generator: UUIDv7 → 23-char Base58. newString()
  mock/                # throwaway in-memory model + seed data + selectors
server/index.ts        # bun serve: static client + /api stub
build.ts               # static build (globs client/**/*.html → dist/)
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
