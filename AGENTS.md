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
non-trivial changes. The shared vocabulary (the canonical word for each pane,
entity, and entry) is in [notes/GLOSSARY.md](notes/GLOSSARY.md) — use those
terms when writing code and docs.

> Direction change: an earlier plan (a SQLite-backed bun server as primary, plus
> a REST `api` mode) has been **dropped** in favor of Electron + JSON. See
> PLAN-ELECTRON.ja.md.

> Scope expansion (built): Todaily grew from a pure TODO app into TODO **+ a
> Slack-style activity log** (a day-scoped timeline mixing user notes with curated
> task "milestone" events) in a two-pane window. (A standalone Wiki was deferred
> here but has since been **built**, and a day-scoped **Meetings** pane was added —
> see the Wiki / Meetings / unified-log notes below.) Folded into SPEC.md (§3.7,
> §5.10, `LogEntry` / `logs[]` / `timeline()`); the decision record is in
> [notes/PLAN-ACTIVITY-LOG.ja.md](notes/PLAN-ACTIVITY-LOG.ja.md) and the phased
> build plan in [notes/PLAN-ACTIVITY.md](notes/PLAN-ACTIVITY.md).

> Current state (PLAN-ELECTRON Phases 1–5 done): the pure domain layer
> ([client/domain/](client/domain/)) and the `TodoStore` abstraction
> ([client/store/](client/store/)) exist; `App.tsx` talks only to `store`. The
> build is **electron-vite** — `electron/main/` opens a `BrowserWindow` that loads
> the React renderer. The authoritative, persisted `TodoService` + `FileStore`
> ([electron/main/store/](electron/main/store/)) boot in the main process and own
> `userData/data.json` (atomic, debounced writes; shared curated system-entry log;
> single-level parent guard; `archiveDone`). **`ipc` mode is now live** (default):
> [electron/main/ipc.ts](electron/main/ipc.ts) registers the `todaily:*` invoke
> channels, [electron/preload/index.ts](electron/preload/index.ts) exposes the
> whitelisted `window.todaily` bridge, and the renderer's `IpcStore`
> ([client/store/ipcStore.ts](client/store/ipcStore.ts)) round-trips to it.
> `App.tsx` re-syncs on main-initiated changes via `store.subscribe`
> (`todaily:store-changed`). (The earlier per-item **Search** filter and one-way
> **Export-items-to-folder** button — `obsidian.ts` — have been dropped; daily
> export now happens only via **End of day**, below.)
> `MemoryStore` is now test/fallback-only; `LocalStore` stays spec'd out. **Phase 6
> (OS integration) is now done:** a single-instance lock + window lifecycle
> ([electron/main/index.ts](electron/main/index.ts)), a tray (show/hide/quit +
> "Open at Login") ([electron/main/integrations/tray.ts](electron/main/integrations/tray.ts)),
> a global quick-capture hotkey
> ([electron/main/integrations/shortcuts.ts](electron/main/integrations/shortcuts.ts))
> that fires `todaily:focus-capture` → the renderer focuses the **activity-log
> composer** (the single capture surface; `store.create` / `store.appendLog` — see
> the activity-log note below, which repointed this away from the old toolbar
> quick-capture input), and native
> notifications ([electron/main/integrations/notifications.ts](electron/main/integrations/notifications.ts),
> fired on archive-done). All PLAN-ELECTRON phases (1–6) are complete.

> Activity log (PLAN-ACTIVITY Phases A–E done): the Slack-style, day-scoped
> timeline is **built**. The pure domain layer adds `LogEntry`
> ([client/domain/types.ts](client/domain/types.ts)), the curated-event →
> system-message mapping ([client/domain/timeline.ts](client/domain/timeline.ts)),
> and the send-time note-vs-task Markdown parse
> ([client/domain/parseMessage.ts](client/domain/parseMessage.ts)). Persistence put
> a third `logs[]` array in the blob, with a 1→2 migration that
> backfills `logs: []` ([electron/main/store/fileStore.ts](electron/main/store/fileStore.ts));
> (this `LogEntry`/`TimelineEntry` split was later unified — see the unified-log
> note below);
> `TodoService` owns log CRUD + `timeline()` + `endOfDay()`
> ([electron/main/store/service.ts](electron/main/store/service.ts)). New `todaily:*`
> channels (`timeline` / `log-append` / `log-edit` / `log-remove` / `end-of-day`)
> round-trip through the preload bridge and `IpcStore`; `end-of-day` writes a daily
> Markdown file ([electron/main/export/dailyLog.ts](electron/main/export/dailyLog.ts)),
> clears the day's `logs`, archives done items, and broadcasts `store-changed`. The
> renderer is a **two-pane shell** ([client/App.tsx](client/App.tsx)): a collapsible
> TODO board over the [ActivityLog](client/components/ActivityLog.tsx) timeline with
> a pinned [Composer](client/components/Composer.tsx) (Enter sends; the vendored
> Lexical editor gained an `onEnter` hook for this). `App.tsx` runs the send
> pipeline (`parseMessage` → `store.create` per task + `store.appendLog` for the
> note) and folds `store.timeline()` into `refresh()`. The toolbar's standalone
> **Archive done** button was replaced by **End of day** (export + clear + archive).

> File-tree persistence (PLAN-FILE-STORAGE Phases 1–7 done): persistence moved
> from a single `data.json` blob to a **hybrid** — a working-set JSON (active
> items + the day's events/logs) plus a human-/agent-readable **Markdown file
> tree** under a user-configurable `vault` root. **Curated-only events:** the
> full-field audit log + per-item `events(itemId)` API were dropped;
> `client/domain/events.ts` exports the curated system-entry factory (created /
> deleted / status→done / horizon→archived only, carrying titles; named
> `curatedEvents` at the time, later `curatedSystemEntries` — see the unified-log
> note below), and the day-scoped event/log stream is cleared at end-of-day.
> **Per-item Markdown:** the pure
> `client/domain/itemMarkdown.ts` (`serializeItem` / `parseItem`) backs
> `todo/YYYYMM/<YYYYMMDD> <title>.md` files; `electron/main/store/` gains
> `vault.ts` (path resolver, files pinned to the creation month — archive/restore
> is index-only, no `fs` rename), `itemFiles.ts`, `archivedIndex.ts`
> (`todo/archived.md` — link + `archivedAt` + `title` + `id`), and a shared
> `atomicWrite.ts`. **Schema 3:** `data.json` is `items` (active only) +
> day-scoped `events`/`logs`; a one-shot 2→3 relocation in `TodoService.open`
> evicts archived items to the tree. **End-of-day** is one
> `service.endOfDay()` pipeline (mirror today's items → write `daily/YYYY/MM/DD/
> YYYYMMDD.md` → archive done into the tree → clear the day). **Settings:**
> `settings.json` (vault root) via `electron/main/settings.ts` + a Rail gear
> (folder picker, applies on relaunch). **Archived view** reads `archived.md`
> via `store.archivedRefs()` / `getArchived` / `restore` (restores to
> `someday`); per-item archive UI was removed (archiving is EOD-only). The
> `todaily:events` / `todaily:archive-done` channels were removed.

> Standalone Wiki + `[[wikilink]]` (built — SPEC §6.7, notes/PLAN-WIKILINK.ja.md):
> `[[Name]]` (and `[[Name|alias]]`) is recognized in **every** Markdown editor and
> links to a standalone Wiki page (`#/wiki/<name>` — distinct from each item's
> `wiki` field). The wikilink node/transformer/plugin live Todaily-side in
> [client/lexical-wikilink/](client/lexical-wikilink/); the vendored editor only
> gained **generic** `extraNodes` / `extraTransformers` / `extraPlugins` seams
> (VENDOR.md local change #3), wired through
> [MarkdownEditor](client/components/MarkdownEditor.tsx) (its `onWikiLinkClick`
> defaults to hash-navigation, so every editor gets clickable links for free).
> Each page is a `WikiPage { name, body, tags, comments }` (the Wiki view mirrors
> the Meeting notes view — fixed header + title/tags row + borderless body + a
> bottom comment pane) backed by **one Markdown file**. The on-disk format is
> owned by [client/domain/wikiMarkdown.ts](client/domain/wikiMarkdown.ts)
> (`serializeWiki` / `parseWiki`, round-trip): a page with **no tags/comments is
> its `body` verbatim — no frontmatter** (the filename is the identity, files stay
> clean for Obsidian, and any frontmatter the user authored lives in the body);
> otherwise Todaily manages just a `tags:` frontmatter line + a trailing
> `## Comments` section, carrying every other line (incl. foreign frontmatter)
> through unchanged. A `/` in the name nests (`subdir/foo` → `wiki/subdir/foo.md`,
> Obsidian-style); slug is lossy, so same-slug names share a file.
> `electron/main/store/` gains `wikiFiles.ts` + `vault.wikiPath`;
> `TodoService.getWiki` / `saveWiki(page)` / `renameWiki(from, page)` /
> `removeWiki(name)` (also on `MemoryStore`) read/write on edit via the
> `todaily:wiki-get` / `todaily:wiki-save` / `todaily:wiki-rename` /
> `todaily:wiki-remove` channels — **no `data.json` schema change** (pages are
> file-only, not day-scoped, never archived; the renderer holds the authoritative
> page and sends the whole next page). The renderer adds a `#/wiki/:name` route +
> [WikiPage](client/components/WikiPage.tsx) (its title is click-to-edit for
> **rename**, with a trash-button **delete**). **Rename/delete are built:** rename
> moves `wiki/<slug>.md` to the new slug (`renameWikiFile`) and refuses a clobber
> of a different existing page (`wiki-rename-conflict`); delete unlinks the file;
> **wikilink references elsewhere are left dangling** (no vault-wide rewrite).
> **Obsidian interop is first-cut (decision C):** fixed `wiki/` placement, relying
> on Obsidian's basename/suffix resolution; a page created in Obsidian (in its own
> new-note folder) won't be found by Todaily. A Wiki index view, vault-wide
> resolution + a configurable creation folder are not built yet.

> Meetings (built — SPEC §3.8/§5.11): a day-scoped right pane alongside the
> activity log. The `Meeting` entity ([client/domain/types.ts](client/domain/types.ts))
> carries `title` / `done` / `completedAt` / `notes` / `tags` / `comments[]`; it
> has no status/horizon and is never archived (the file is the durable record).
> `client/domain/meetingMarkdown.ts` (`serializeMeeting`, write-only — no parser)
> backs `meeting/YYYYMM/<YYYYMMDD> <slug>.md`, written **only at end-of-day** and
> then cleared with the day's logs. `TodoService`/`MemoryStore` own
> `listMeetings` / `getMeeting` / `addMeetings` / `updateMeeting` / `removeMeeting`
> over the `todaily:meeting*` channels (renderer-driven, no `store-changed`
> broadcast); the renderer adds [MeetingsPane](client/components/MeetingsPane.tsx)
> (list + registration popover) + a `#/meeting/:id`
> [MeetingPage](client/components/MeetingPage.tsx) (notes + comments). The daily
> log gains a `## Meetings` section. **`removeMeeting` is JSON-only — it never
> touches the file tree** (a same-day delete predates any file; a meeting already
> exported at a prior EOD has left `meetings[]` and is unreachable, so finalized
> files are intentionally kept).

> Unified log (built — SPEC §3.5/§3.7, notes/PLAN-UNIFIED-LOG.md): the earlier
> three streams (user notes `logs[]`, item milestones `events[]`/`ItemEvent`, and
> a derived meeting-completion event) were collapsed into **one append-only
> `logs[]`** of `LogEntry = UserLogEntry | SystemLogEntry` (discriminated by
> `kind`). `events.ts` exports `curatedSystemEntries(prev, next, at)` +
> `meetingDoneEntry` (emitting `item.created` / `item.deleted` / `item.done` /
> `item.archived` / `meeting.done` system entries with a pre-rendered `message`);
> `ItemEvent`, `TimelineEntry`, the `events[]` blob array, `curatedEvents`, and the
> `buildTimeline` merge/title-lookup are **gone** — `buildTimeline` now just
> filters `logs[]` by local day and sorts. `store.timeline()` returns `LogEntry[]`;
> `editLog`/`removeLog` reject `kind: "system"`. **Schema 6** is the current blob
> (`{ schema, items, logs, meetings }`, no `events`): schema 4 added the day-scoped
> `meetings[]`, schema 5 unified the log (the 3/4→5 migration tags pre-5 entries
> `kind:"user"` and drops `events[]`), schema 6 renames the meeting `wiki` field
> to `notes` and adds a meeting `tags[]` field (shape-only changes on `meetings[]`).
> Meeting completion appends one immutable
> `meeting.done` entry on the first `done: false→true` (guarded by
> `completedAt == null`).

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
  App.tsx              # root: state, mutators, hash routing, two-pane shell, send pipeline
  components/          # List/Kanban views, DetailPage, WikiPage, MeetingsPane + MeetingPage, pills, MarkdownEditor, ActivityLog + Composer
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
