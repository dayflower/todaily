# Todaily

**A today-focused personal TODO & activity log — a local-first desktop app.**

Todaily keeps your attention on *today*: what you plan to do, and what you actually did. Both live on one screen. Yesterday and last week aren't browsed inside the app — they're exported to plain Markdown and left to tools that are built for that (Obsidian, your editor, `grep`, or an AI assistant let loose on the files).

<!--
  Screenshot placeholder — drop an actual image at docs/screenshot.png and this
  link will render. Until then the link is intentionally dangling.

![Todaily screenshot](docs/screenshot.png)
-->

## What is Todaily?

Todaily is built around a single idea: **most of the time you only need to think about today.**

- **Two surfaces, one window.** A **board** answers *"what should I do?"* and a day-scoped **Timeline** answers *"what did I do?"*. They sit side by side, so planning and logging happen in the same place without context switching.
- **Just for you.** Todaily is single-user and local-first. There are no accounts, no sharing, no assigning tasks to other people — it's your personal workspace and nothing else.
- **Today is the working set.** The Timeline, your daily notes, and the day's daily tasks hold only the current day. When you wrap up with **End of day**, they get exported to Markdown and the slate is cleared for tomorrow.
- **Your history lives in Markdown.** Everything Todaily exports is a plain, Obsidian-readable Markdown tree on your disk. Browsing the past and searching across days is delegated to whatever Markdown tool you already love.

## What Todaily is *not*

- **Not a place to browse the past.** Previous days aren't viewable in-app by design — that's what the exported Markdown (and a tool like Obsidian) is for.
- **Not multi-user.** No accounts, no sign-in, no sharing, no assigning tasks to others, no real-time sync.
- **Not a replacement for Obsidian** or a general knowledge base. Todaily doesn't try to be your knowledge base — it's the fast front-end for today that happens to write Markdown your other tools can read. Point its vault at (or alongside) your Obsidian vault and the two coexist: Todaily captures and logs the day, Obsidian owns long-term browsing, linking, and search.

## Highlights

- **Two independent axes for tasks.** Every task has a **Status** (`Inbox → Ongoing → Doing → Waiting → Done`) and a **Horizon** — when you intend to act (`Today / Week / Someday`, plus `Cold` for things you want out of sight and `Archived` for finished work). The two are orthogonal, so a "doing" task can sit in any horizon.
- **List or Kanban — same data, two lenses.** View one horizon as a grouped list or split it into status columns. Neither is the "real" one; switch freely.
- **Quick capture that does the parsing for you.** Type into the **Composer** and Todaily reads it as a Markdown outline: checkbox lines become tasks (with the right status from a prefix like `[doing]` or `[x]`), nested checkboxes become sub-tasks, and plain prose becomes a Timeline note. One message can create several tasks *and* log a note at once. A global hotkey jumps straight to the Composer.
- **A running Timeline of your day.** A Slack-style stream that interleaves your own notes (editable, with one-level replies) and automatic milestones (task created, done, archived, daily task completed…).
- **Daily notes.** One free-form Markdown document for the day's reflective prose, separate from the discrete Timeline entries.
- **Daily tasks.** A day-scoped side list for the day's simple, routine to-dos — star them, check them off, take notes. Lighter than a full task; tag them however you like (e.g. `#meeting`) since Todaily gives them no special meaning.
- **Wiki pages & links.** Standalone long-form pages reachable from any editor via `[[wikilink]]`. Inline `#hashtags` and a tag search tie related items, daily tasks, and pages together.
- **Keyboard-driven.** Pane-aware cursor navigation, shortcuts, and an optional hint bar. A command palette (⌘K) can also run your own scripts to extend the app.
- **End of day.** One button finalizes the day: it exports the Timeline, daily notes, and daily tasks to Markdown, archives the tasks you finished, and clears the day's streams.

## Your data

Everything stays on your machine. There is no server and no sync.

- A small **working-set JSON file** holds your active tasks and the current day's streams.
- A configurable **vault** holds the durable, **Obsidian-readable Markdown tree**:

  ```
  <vault>/
    todo/YYYYMM/<date> <title>.md     # one file per task
    daily/YYYYMM/<date>.md            # the day's Timeline, notes & daily tasks
    wiki/<...>/<name>.md              # standalone wiki pages
  ```

Todaily's export is essentially **one-way**: it writes Markdown for you and your other tools to read. (The one round-trip is restoring an archived task.) So you can safely open the vault in Obsidian to browse, link, and search your history.

## Getting started

### Install

Todaily ships as a macOS desktop app. Grab the latest `.dmg` or `.zip` from the releases page and open it.

> **Note:** there is no published release yet (the app is at an early `0.1.0`). For now, build it from source — see below.

### Build from source

Requirements: Node.js and npm. (Builds target macOS.)

```sh
npm install      # install dependencies

npm run dev      # run the app in development (with hot reload)

npm run build    # build the app
npm run start    # run the built app

npm run dist     # package a distributable macOS app (.dmg / .zip)
```

## Extending Todaily with scripts

The command palette (⌘K) can run **your own scripts** so you can extend Todaily without touching its code. The feature is **off until you opt in**: point **Settings → Commands directory** at a folder, and every executable file in it (and its subdirectories) shows up in the palette. Leaving the directory unset keeps it disabled — and since it runs arbitrary executables you placed there, it's deliberately single-user and local, like the rest of the app.

A script is named by its path relative to that directory with the extension dropped (`foo/bar.sh` → `foo/bar`). Optional Raycast-style metadata in the file's head comments tunes how it appears and what it asks for:

```sh
#!/bin/sh
# @todaily.title       Log a quick note
# @todaily.description Append a note to today's Timeline
# @todaily.arg note text What happened?
printf '{ "action": "append-log", "body": "%s" }\n' "$1"
```

- `@todaily.title` — display name (defaults to the filename)
- `@todaily.description` — one-line description
- `@todaily.arg <name> <type> <placeholder>` — one declared argument the palette collects in a form before running (repeatable, in argv order; `type` is `text` for now)

When run, the script is invoked with the form values as positional arguments, with `cwd` set to the commands directory and a few `TODAILY_*` variables in its environment (it's killed after 15s). To make something happen it must print JSON to stdout describing one or more **actions**. The output can be a single action object, an array of them, or `{ "actions": [...] }`:

```jsonc
// one action
{ "action": "append-log", "body": "Shipped the release 🚀" }

// several at once
{ "actions": [
  { "action": "append-log", "body": "Standup done" },
  { "action": "create-daily-task", "items": [{ "title": "Reply to Alice", "star": true }] }
] }
```

### `append-log` — add a note to today's Timeline

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `body` | string | yes | Markdown body of the note. |

### `create-daily-task` — add one or more daily tasks

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `items` | array | yes | One daily task per entry (fields below). |
| `items[].title` | string | yes | Task title. |
| `items[].notes` | string | no | Markdown notes. |
| `items[].star` | boolean | no | Star (pin) the task. |
| `items[].tags` | string[] | no | Tags; leading `#` is stripped, then trimmed and deduped. |

A non-zero exit, a timeout, or unparseable output surfaces as an error toast. The action set is open — more will be added over time.

## License

[MIT](LICENSE)
