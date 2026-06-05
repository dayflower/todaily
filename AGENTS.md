# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

**Todaily** — a single-user, local-first personal TODO app. Tasks live on two
orthogonal axes: **status** (Inbox → Active → Focus → Waiting → Done) and
**horizon** (Today / Week / Someday), shown through two interchangeable board
views (List / Kanban) plus a full-page detail view.

The same UI is meant to run against two storage backends behind one abstraction:
a SQLite-backed bun server (primary) and `localStorage` (static demo, GitHub
Pages). The full design is in [notes/SPEC.md](notes/SPEC.md), which is the
canonical specification — read it before making non-trivial changes.

> Current state: the code under [client/](client/) is a **throwaway UX
> prototype** with in-memory dummy data ([client/mock/](client/mock/)). It
> defines the intended look and interactions. The storage abstraction
> (`client/store/`, `client/domain/`, `server/db.ts`, `server/items.ts`)
> described in the spec does **not** exist yet.

## Tech stack

- **Runtime / bundler:** [Bun](https://bun.sh) (server, build, and package
  manager). SQLite via `bun:sqlite` (planned).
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
  Pass `TODAILY_STORAGE=api` to build the server-backed client.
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
