# Electron Migration — Implementation Plan

How to take Todaily from its current state (a Bun-served, in-memory React
prototype) to the target: an **Electron desktop app** whose renderer talks to
the main process through a single `TodoStore` abstraction, persisting to a
**JSON file**.

This is the *how* and *in what order*. The *why* (Bun/Electron/Tauri choice,
backend-weight estimate, mode policy) lives in
[PLAN-ELECTRON.ja.md](PLAN-ELECTRON.ja.md); the *what* (data model, IPC
channels, UI behavior) is canonical in [SPEC.md](SPEC.md). Where this plan and
SPEC.md disagree, SPEC.md wins — and this plan should be corrected.

---

## 0. Current state (starting point)

What actually exists today, verified against the tree:

- **Runtime:** Bun. `package.json` is still `bun-react-template`; scripts are
  `dev`/`start` (`server/index.ts`) and `build` (`build.ts`). No Electron, no
  Vite.
- **Data:** fully in-memory. [client/App.tsx](../client/App.tsx) seeds React
  state from [client/mock/data.ts](../client/mock/data.ts) and owns *every*
  mutation as a local `setItems(...)` closure (`patch`, `toggleDone`,
  `repositionItem`, `addComment`, …). A module constant `NOW_ISO` stands in for
  "now". There is no persistence, no event log, no async.
- **Domain logic** lives under `client/mock/`:
  [types.ts](../client/mock/types.ts) (Item/Status/Horizon/…),
  [selectors.ts](../client/mock/selectors.ts) (`applyFilters`, `byHorizon`,
  `archivedItems`, `childMap`, `childStats`, `listTree`, `moveTopLevel`,
  `kanbanColumns`), [visuals.ts](../client/mock/visuals.ts) (style maps + date
  helpers), [data.ts](../client/mock/data.ts) (seed).
- **Components** (`client/components/*`) import types/selectors/visuals directly
  from `../mock/*` — ~12 files reference `../mock/`.
- **No store abstraction, no `domain/`, no `electron/`** yet. There is also a
  third board view (`HorizonView`, the all-horizons board) that exists in code
  but isn't mentioned in the spec/plan prose — keep it; it rides along on the
  same mutators.
- Lexical is **already vendored** at
  [client/lib/lexical-markdown/](../client/lib/lexical-markdown/) and wired
  through `MarkdownEditor.tsx`. No work needed there.

**Design implication that drives the ordering below:** the domain logic is
pure and client-side today, and the spec keeps it that way (read = load-all +
filter/sort in the renderer; main only does fs/OS glue). So we can extract the
domain and the store *before* touching the build system, keeping a runnable app
at every step.

---

## 1. Strategy

Six phases, each ending on a **runnable app** so regressions surface
immediately. Phases 1–2 happen on the existing Bun setup (cheap, reversible).
Phase 3 swaps the build to electron-vite. Phases 4–6 light up persistence, IPC,
and OS features.

| Phase | Outcome | Still runs on |
| ----- | ------- | ------------- |
| 1 | `client/domain/` exists; `client/mock/` retired except seed | Bun |
| 2 | `App.tsx` talks only to `store`; `MemoryStore`/`LocalStore` behind the `TodoStore` interface | Bun |
| 3 | Build is electron-vite (3 bundles); bun server + `build.ts` retired | Electron shell (renderer in `local`/memory) |
| 4 | Main `service` + `fileStore` persist the JSON blob with events | Electron, data on disk (via a temporary dev bridge) |
| 5 | `preload` + `IpcStore`; renderer↔main over IPC; optimistic + reconcile | Electron, full `ipc` mode |
| 6 | OS integration: global hotkey, tray, single-instance, notifications | Electron, native |

Two product features — **manual end-of-day archive** and **one-way export** —
are folded into phases 4–6 (service method + IPC + toolbar button).

Commit per phase, directly to `main` (repo convention). Run `bunx biome check`
(then the electron-vite lint once it exists) before each commit.

---

## 2. Phase 1 — Extract the domain (`client/mock/` → `client/domain/`)

**Goal:** a pure-TS layer that the renderer *and* (later) the Electron main
process both import. No behavior change.

**Tasks**

1. Create `client/domain/`:
   - `types.ts` ← move `client/mock/types.ts` verbatim (Item, Comment, Status,
     Horizon, Size, the `*_ORDER` / `*_LABEL` constants). Add `NewItem` and the
     `TodoStore` interface here or in `store/types.ts` (see Phase 2) — keep it
     pure-TS, no React, no DOM.
   - `selectors.ts` ← move `client/mock/selectors.ts` (all read/derive helpers).
     These stay renderer-only in practice but are pure, so they belong with the
     shared domain.
   - `events.ts` ← **new.** The diff→events logic the prototype never had:
     ```ts
     export function diffItem(
       prev: Item | null, next: Item, at: string
     ): ItemEvent[];   // per-field events; created/deleted; tag_added/removed
     ```
     Plus the `ItemEvent` type (SPEC §3.5) and a monotonic id helper. This is
     the single most important *new* piece — both `LocalStore` and the main
     `service` will call it so "same behavior in every mode" holds.
2. Decide where `visuals.ts` lives. It is presentation (Tailwind class maps +
   date formatting), not domain. Move it to `client/lib/visuals.ts` (or keep a
   `client/components/visuals.ts`) rather than `domain/`, to keep `domain/`
   importable by the main process without dragging UI strings along.
3. Update the ~12 component imports from `../mock/{types,selectors}` to
   `../domain/*` and `../mock/visuals` to its new home. Mechanical; Biome's
   organize-imports will tidy.
4. Keep `client/mock/data.ts` for now as the **seed** (it becomes the demo/seed
   source in Phase 2). Rename later to `client/domain/seed.ts` when the rest of
   `mock/` is gone.

**Acceptance:** app behaves identically; `client/mock/` contains only the seed;
`grep -r "mock/" client/components` returns nothing; `diffItem` has a unit test
(see §8).

---

## 3. Phase 2 — Introduce the `TodoStore` abstraction

**Goal:** `App.tsx` stops owning mutation-as-`setItems` and instead calls an
async `store`. This is the seam the Electron `IpcStore` will later slot into
with zero renderer changes (SPEC §4.4).

**Tasks**

1. Create `client/store/`:
   - `types.ts` — `TodoStore` interface exactly per SPEC §4.1 (`list/get/events`
     + `create/update/remove/reorder`, all `Promise`-returning), `NewItem`.
   - `index.ts` — `selectStore()` reading `import.meta.env.TODAILY_STORAGE`
     (SPEC §4.3). For Phase 2 the only impl is in-memory; default it.
   - `memoryStore.ts` — **new, temporary.** Holds the blob in memory, seeded
     from `client/mock/data.ts`, runs `diffItem` on writes, resolves
     immediately. This lets us cut `App.tsx` over to the async interface *before*
     any of Electron exists, so Phase 2 is verifiable on Bun.
   - `localStore.ts` — **stub now, real later.** Same logic as `memoryStore` but
     loads/saves the blob to a namespaced `localStorage` key (SPEC §6.4). Spec'd
     out per the plan; implement only enough to compile, or defer to a later
     additive task. (Reviving the GitHub Pages demo is the *only* thing this
     unblocks.)
2. Refactor [App.tsx](../client/App.tsx):
   - On mount: `const data = await store.list()` into state (replaces
     `useState(seedItems)`).
   - Rewrite each mutator to call the store, then reconcile. Adopt the
     **optimistic pattern** (SPEC §4.4): apply to local React state immediately,
     `await store.update(...)`, replace with the returned authoritative `Item`
     on resolve, roll back on error. Wrap the boilerplate in one helper so the
     15-odd mutators stay terse.
   - Drop `NOW_ISO`; timestamps now come from the store's response.
   - The `create()` path (currently absent — there is no "new item" UI, SPEC §8)
     gets minted ids via `newString()` *inside* the store, not the component.
3. Keep `repositionItem`/`moveCard`/`moveHorizon` mapping onto
   `store.update` (the field change) + `store.reorder` (the order). Decide
   whether reorder is one call or two; for a single user, rewriting the full id
   order on each drop is acceptable (SPEC §5.3).

**Acceptance:** app behaves identically; `App.tsx` contains no `setItems`-only
mutation that bypasses `store`; no `fetch`/`localStorage`/`ipcRenderer` anywhere
in the renderer (SPEC §4.4). Optimistic update + rollback demonstrably works
(simulate a rejected write).

> After this phase the renderer is **Electron-ready**: swapping `memoryStore`
> for `IpcStore` in `selectStore()` is the only renderer-facing change left.

---

## 4. Phase 3 — Build system: Bun → electron-vite

**Goal:** three bundles (main / preload / renderer), renderer keeps HMR. This is
the riskiest phase (toolchain swap) and is isolated here on purpose.

**Decision (recommended): `electron-vite`.** It gives the renderer real Vite
HMR (which the prototype's DX depends on) and a clean main/preload/renderer
three-config layout that matches SPEC §7. `electron-forge` is the alternative if
we later want its packaging/installer pipeline; we can add `electron-builder`
for distribution separately without re-tooling, since distribution size is a
non-goal (PLAN-ELECTRON.ja.md §1).

**Tasks**

1. Add deps: `electron`, `electron-vite`, `vite`, `@vitejs/plugin-react`, a
   Tailwind v4 Vite plugin (`@tailwindcss/vite`) to replace
   `bun-plugin-tailwind`. Keep React/Lexical/dnd-kit/lucide as-is.
2. `electron.vite.config.ts` with three sections:
   - **renderer:** root = `client/`, React + Tailwind plugins, `define`/`envPrefix`
     so `import.meta.env.TODAILY_STORAGE` resolves (default `ipc`). Hash routing
     already needs no SPA rewrites.
   - **preload:** entry `electron/preload/index.ts`, CJS/sandbox-compatible output.
   - **main:** entry `electron/main/index.ts`, Node externals.
3. Scaffold minimal `electron/main/index.ts` (create a `BrowserWindow`, load the
   renderer dev URL / built `index.html`, `contextIsolation: true`,
   `nodeIntegration: false`, `sandbox: true`) and an empty
   `electron/preload/index.ts`. No store yet — the renderer still runs on
   `memoryStore`/`local` inside the Electron window.
4. Rewrite `package.json` scripts:
   - `"dev": "electron-vite dev"`, `"build": "electron-vite build"`,
     `"preview"`/`"start"` as needed. Rename the package off
     `bun-react-template`.
   - Keep `bunx biome check` for lint (Biome is runtime-agnostic).
5. **Retire** `server/index.ts`, `build.ts`, and the `api`/SQLite remnants
   (none of the latter exist in code, but scrub any references). Delete the bun
   `dev`/`start` server scripts. Update [AGENTS.md](../AGENTS.md) commands.
6. Update `index.html` / `main.tsx` entry paths for the Vite renderer root if
   needed (Vite wants the HTML as the entry).

**Acceptance:** `electron-vite dev` opens a window showing the working board
with HMR; `electron-vite build` produces main+preload+renderer artifacts; Biome
clean; no `bun run dev`/`server/` left. App still uses in-memory/local store
(persistence comes next).

> Possible sub-risk: Tailwind v4 + Vite plugin parity with the old
> `bun-plugin-tailwind` (content globs, `index.css` `@import`). Verify styles
> render before moving on.

---

## 5. Phase 4 — Main process: service + JSON file store

**Goal:** a real, persisted, authoritative store in the main process, with the
event log and atomic writes. SPEC §6.

**Tasks**

1. `electron/main/store/fileStore.ts` — JSON persistence:
   - Load the versioned blob `{ schema: 1, items, events }` (SPEC §6.2) from
     `app.getPath('userData')/data.json` on start; if absent, start empty (no
     seed in `ipc` — seed is a demo-only concern).
   - Hold the blob in memory; **write-through** with **atomic write**
     (serialize to `data.json.tmp`, `fsync`, `rename` over `data.json`) and a
     **debounce** for edit bursts (SPEC §6.2 / PLAN-ELECTRON.ja.md §6).
   - Path is `userData` for now; user-configurable path is deferred (SPEC §6.2).
2. `electron/main/store/service.ts` — the server-side `TodoStore`:
   - Implements `list/get/events/create/update/remove/reorder`.
   - On `create`/`update`/`remove`: compute events via the **shared**
     `client/domain/events.ts` `diffItem` (imported across the
     renderer/main bundle boundary — both import the same TS source), append
     them, and persist **atomically with the item write** (SPEC §3.5). `update`
     returns the authoritative `Item`.
   - Enforce the **single-level parent rule** here as the final guard (reject a
     `parentId` whose target has a non-null `parentId`) — SPEC §3.4 / §6.2.
   - `create` mints ids with `newString()` and stamps `createdAt`/`updatedAt`;
     timestamps are real `Date` here (the renderer's `NOW_ISO` is gone).
   - Add `archiveDone()` (move all `done` items to `horizon=archived`, stamp
     `archivedAt`, via the normal horizon mutation so it logs a `horizon` event)
     — SPEC §5.1 / §8.
3. **Share the domain across bundles.** Ensure `electron/main/*` can import
   `client/domain/*` (path alias / tsconfig project references in
   electron-vite). This is the linchpin of "same behavior in every mode": the
   main service and `LocalStore` run the *identical* `diffItem`.
4. Temporary verification bridge: before the IPC layer exists, expose the
   service to a tiny dev harness (or wire a throwaway `ipcMain.handle('list')`)
   to confirm load/save/atomic-write/events on disk. This is scaffolding removed
   or formalized in Phase 5.

**Acceptance:** items survive an app restart; `data.json` on disk holds the blob
in the §6.2 shape; killing the app mid-write never corrupts the file (test by
interrupting); editing N fields produces N field-events plus the tag-granular
events; `archiveDone()` moves done items and logs horizon events.

---

## 6. Phase 5 — preload bridge + `IpcStore` (full `ipc` mode)

**Goal:** the renderer's `store` becomes `IpcStore`, talking to main over a
typed, whitelisted bridge. No renderer feature changes — just the seam from
Phase 2 connected to the service from Phase 4.

**Tasks**

1. `electron/main/ipc.ts` — register `ipcMain.handle` for each invoke channel,
   delegating to `service` (SPEC §6.3):
   `todaily:list/get/create/update/remove/reorder/events/archive-done/export`.
   Keep handlers thin — marshalling only; logic stays in `service`.
2. `electron/preload/index.ts` — `contextBridge.exposeInMainWorld('todaily', …)`
   mapping each `TodoStore` method to `ipcRenderer.invoke('todaily:*', …)`, plus
   subscription helpers with safe unsubscribe:
   `onFocusCapture(cb)`, `onStoreChanged(cb)`, `onExternalChange(cb)` (SPEC §6.3
   send channels). **Whitelist channel names**; never expose raw `ipcRenderer`
   (security: `contextIsolation`/`sandbox` already set in Phase 3).
   - Type the surface (`window.todaily: TodaiilyBridge`) in a `.d.ts` shared
     with the renderer.
3. `client/store/ipcStore.ts` — `IpcStore implements TodoStore`, each method a
   one-liner over `window.todaily.*`. Add it to `selectStore()` as the default
   (`ipc`); `memoryStore` becomes test-only.
4. **Single-source-of-truth reconcile (SPEC §4.4):** main `send`s
   `todaily:store-changed` after any *main-initiated* mutation (archive-done,
   future import). The renderer subscribes via `onStoreChanged` and re-syncs with
   `store.list()` (a `revision`-based delta is a later optimization for
   multi-window). Renderer-initiated writes already reconcile via the returned
   `Item` (Phase 2).
5. Wire the **toolbar buttons** that were placeholders: **Archive done** →
   `window.todaily.archiveDone()` → `todaily:archive-done`; this returns/triggers
   a `store-changed` so the board updates (SPEC §5.1).
6. **Export (one-way)** — `electron/main/export/obsidian.ts` renders `Item[]` →
   Markdown/JSON to disk; `ipcMain.handle('todaily:export')`; toolbar **Export**
   action calls it. `ipc`-only; no-op in `local` (SPEC §6.2 / §8). Reading files
   back is a non-goal.
7. Add **loading / empty / error states** in the renderer for the now-genuinely
   async store (SPEC §8): initial `list()` spinner, write-failure rollback toast.

**Acceptance:** fresh Electron build runs entirely through IPC; create/edit/
reorder/delete persist and survive restart; Archive done and Export work from
the toolbar; pulling the main process mid-write doesn't corrupt; no raw
`ipcRenderer` reachable from the renderer (`window.ipcRenderer` undefined).

---

## 7. Phase 6 — OS integration

**Goal:** the native-desktop payoff (PLAN-ELECTRON.ja.md §1). Each is small and
independent; ship incrementally.

**Tasks**

1. **Single-instance lock** + window lifecycle in `electron/main/index.ts`
   (`app.requestSingleInstanceLock()`; focus the existing window on second
   launch).
2. **Global hotkey quick-capture** — `electron/main/integrations/shortcuts.ts`:
   register a `globalShortcut`; on press, `win.show()/focus()` and
   `send('todaily:focus-capture')`. Renderer subscribes (`onFocusCapture`) and
   focuses the quick-input field. (Depends on the "where to add a new item" UI —
   SPEC §8 open item — so this may land with that feature.)
3. **Tray** + **notifications** — `integrations/tray.ts`,
   `integrations/notifications.ts`. Minimal: show/hide window from tray.
4. **Login-item** (launch at login) — optional, behind a setting.
5. **macOS accessibility permission** handling for global hotkey / bring-to-front
   (PLAN-ELECTRON.ja.md §8) — detect, and surface a prompt/guide if not granted.

**Acceptance:** second launch focuses the running window; the global hotkey
brings the app forward and focuses quick capture; tray show/hide works.

---

## 8. Cross-cutting concerns

- **Event log / audit (SPEC §3.5).** New in this migration; centralized in
  `client/domain/events.ts` and exercised by both `LocalStore` and the main
  `service`. Unit-test `diffItem` against the full field matrix (title, detail,
  status, horizon, starred, size, parentId; `tag_added`/`tag_removed`;
  `created`/`deleted`) before it ships in Phase 1.
- **Shared-bundle discipline.** `client/domain/*` MUST stay pure TS (no React,
  no DOM, no Node) so both the renderer and main bundles import it cleanly.
  Enforce with a tsconfig path alias and, ideally, a lint boundary rule.
- **Optimistic update + reconcile (SPEC §4.4).** One helper in `App.tsx`; the
  authoritative `Item`/`store-changed` is the truth, the React state is a cache.
- **Security.** `contextIsolation: true`, `nodeIntegration: false`,
  `sandbox: true`, channel whitelist, no raw `ipcRenderer` — set in Phase 3,
  verified in Phase 5.
- **`local` demo (spec'd out).** Keep `selectStore()` indirection and the pure
  `domain/` split so reviving GitHub Pages is purely additive: implement
  `localStore.ts` fully + a static renderer-only electron-vite build with
  `TODAILY_STORAGE=local` + re-add the seed. Don't build it now.

---

## 9. Testing

- **Unit:** `diffItem` (event matrix); `fileStore` atomic-write/debounce
  (interrupt mid-write → no corruption); single-level parent guard rejects.
- **Store-contract:** one suite run against `memoryStore` *and* (later)
  `localStore`/`IpcStore` to prove the implementations agree.
- **Manual / e2e:** restart-persistence, optimistic rollback on a forced write
  failure, archive-done, export output, global hotkey focus.
- Biome clean before every commit; add a `typecheck` script
  (`tsc --noEmit` across the three tsconfigs) since electron-vite splits configs.

---

## 10. Open decisions (resolve as encountered)

Inherited from PLAN-ELECTRON.ja.md §8 / SPEC §8 — flagged where this plan takes
a default:

- **electron-vite vs electron-forge** → plan defaults to **electron-vite**
  (renderer HMR, clean 3-bundle layout); add `electron-builder` for distribution
  separately if/when needed.
- **`data.json` location** → default **`userData/data.json`**; user-configurable
  path deferred (SPEC §6.2).
- **Where/how to add a new item** (SPEC §8) — no "new item" UI exists yet; needed
  before the global-hotkey quick-capture (Phase 6) is meaningful.
- **`now`/`focus` single-item constraint** (SPEC §3.2 / §8) — left multi-item;
  layer on later if wanted.
- **Two-way Obsidian sync** — non-goal for now; export stays one-way (SPEC §1).
- **Comment editing**, **sub-todo reorder/inline-add** — prototype gaps (SPEC §8),
  orthogonal to the migration; schedule independently.
- **Reorder strategy** — full id-order rewrite vs fractional `sortOrder`
  midpoint insertion; full rewrite is fine for a single user (SPEC §5.3).
