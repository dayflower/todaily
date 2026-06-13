# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project

**Todaily** — a single-user, local-first personal TODO app. Task items live on
two orthogonal axes: **status** (Inbox → Ongoing → Doing → Waiting → Done) and
**horizon** (Today / Week / Someday, plus the terminal Archived), shown through
two interchangeable board views (List / Kanban) plus a full-page detail view.
The window is laid out **`Rail │ center column │ Meeting pane`**, where the
center column is a **Main pane** (top — board / Task item detail / daily notes /
Wiki page / Meeting item detail) over a **Sub pane** (bottom — the **Timeline
pane** or a **Comments pane**, with the **Composer** pinned at its bottom).

The target architecture is an **Electron desktop app**: the React renderer talks
to the Electron main process (which persists to a **JSON file**) through one
storage abstraction (`ipc` mode). An optional `localStorage` static demo
(`local` mode, GitHub Pages) is currently spec'd out. The full design is in
[notes/SPEC.md](notes/SPEC.md) (canonical); the migration rationale and the
main/preload/renderer split are in
[notes/PLAN-ELECTRON.ja.md](notes/PLAN-ELECTRON.ja.md). Read both before
non-trivial changes. The shared vocabulary (the canonical word for each pane,
entity, and entry) is in [notes/GLOSSARY.md](notes/GLOSSARY.md) — use those
terms when writing code and docs.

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
  Markdown round-trips, so stored content stays plain text. `[[wikilink]]`
  support is a Todaily-side extension ([client/lexical-wikilink/](client/lexical-wikilink/))
  plugged into the editor's generic seams (SPEC §6.7).
- **Routing:** tiny hash router in [client/App.tsx](client/App.tsx) (`#/item/:id`,
  `#/wiki/:name`)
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
  baked in via `define` in `electron.vite.config.ts`. Defaults to `ipc` (the
  persisted Electron store, via the preload bridge); `local` (localStorage demo,
  spec'd out) and `memory` (in-memory; the vitest fallback) are the alternatives.
- TypeScript is `noEmit`; the project is split into a Node config
  (`tsconfig.node.json`, Electron main/preload + the vite config) and a Web
  config (`tsconfig.web.json`, the renderer), with `tsconfig.json` referencing
  both.

## Layout

```
client/                # renderer (Vite root)
  App.tsx              # root: state, mutators, hash routing, Rail/center-column/Meeting-pane shell, send pipeline
  components/          # List/Kanban views, DetailPage, WikiPage, MeetingPane + MeetingPage, pills, MarkdownEditor, TimelinePane + Composer
  domain/              # pure-TS model + selectors + curatedSystemEntries + timeline filter + parseMessage + item/meeting/wikiMarkdown
  store/               # TodoStore/TodoClient + IpcStore (ipc) / MemoryStore / LocalStore + selectStore
  lib/hqid7.ts         # id generator: UUIDv7 → 23-char Base58. newString()
  lib/lexical-markdown/ # vendored Lexical Markdown editor (patched: onEnter hook + generic extension seams)
  lexical-wikilink/    # Todaily-side [[wikilink]] node/transformer/plugin (plugs into the editor's seams)
  mock/data.ts         # seed data (in-memory)
electron/
  main/index.ts        # Electron entry: boots TodoService, BrowserWindow loads renderer
  main/store/          # FileStore (atomic+debounced JSON, schema 6 + migrations) + TodoService + vault/itemFiles/meetingFiles/archivedIndex
  main/store/wikiFiles.ts # standalone Wiki page IO (wiki/<slug>.md, plain Markdown — no frontmatter)
  main/ipc.ts          # ipcMain.handle todaily:* channels (items + logs/timeline/end-of-day + meetings + wiki) → TodoService
  main/export/         # dailyLog.ts: timeline → daily Markdown (end-of-day)
  main/integrations/   # OS glue: tray, global hotkey (shortcuts), notifications
  preload/index.ts     # contextBridge → whitelisted window.todaily bridge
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
- **Commit messages are a single line** — a Conventional-Commit-style subject
  only, no body paragraphs. Trailers (e.g. `Co-Authored-By:`) are fine. Put the
  detail in the code/PR, not the commit body.
