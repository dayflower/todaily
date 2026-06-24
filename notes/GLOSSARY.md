# Glossary

Ubiquitous language for Todaily — the canonical word for each concept when
talking about the app or naming code. One concept, one word. (This is a
developer vocabulary; the UI is free to keep its own copy, e.g. the visible
"TO DO" label.)

## Layout

The window is `Rail │ center column │ Daily tasks pane`, where the center column is
a **Main pane** (top) over a **Sub pane** (bottom).

- **Rail** — the left vertical nav strip (mode toggles, settings, End of day).
- **Main pane** — the top of the center column; a swappable area. Shows one of:
  the board (List / Kanban), a Todo item detail, daily notes, a Wiki page, or a
  Daily task detail.
- **Sub pane** — the bottom of the center column. Holds either the **Timeline
  pane** (Todo board / daily notes) or the **Comments pane** (Todo item / Wiki
  page / Daily task detail), with the **Composer** pinned at its bottom.
- **Timeline pane** — the Sub pane in Todo / daily-notes modes: a day-scoped
  chronological stream, independent of the Main pane's content. Shows
  **Activity log** and **System log** entries.
- **Comments pane** — the Sub pane on a detail page: the entity's `logs[]`
  attached to the Main pane's Todo item / Wiki page / Daily task — threaded
  **Comment entries** interleaved with read-only **System log** milestones for
  that entity (SPEC#timeline).
- **Composer** — the input box pinned at the bottom of the Sub pane. Adds an
  Activity log when the Sub pane is the Timeline pane, or a Comment entry when
  it is the Comments pane.
- **Daily tasks pane** — the right-hand, day-scoped list of Daily tasks.

## Entities & entries

- **Todo item** — a single task (the central entity). Has a Status and a Horizon.
  Tends to be a heavier, has-a-completion-condition piece of work (project-like).
- **Daily task** — a simple, day-scoped task in the Daily tasks pane: the day's
  routine, lightweight to-dos (activity-like), distinct from the heavier Todo
  item. Todaily gives them no special semantics — "is this a meeting?" and the
  like are just user-applied tags (SPEC#daily-tasks).
- **Wiki page** — a standalone, named long-form page (the `[[wikilink]]` target).
- **Activity log** — a human-authored entry in the Timeline pane (via the Composer).
- **System log** — a system-generated entry in the Timeline pane (e.g. item
  created / done, daily task done). Immutable.
- **Comment entry** — a threaded human comment in a Comments pane. Lives in the
  entity's `logs[]` alongside read-only system milestones (the entity-side twin
  of a Timeline System log; dual-written on the same mutation).

## Lifecycle & interaction

- **End of day (EOD)** — exports the day's Timeline (with the day's Daily tasks
  inlined into it), archives done Todo items, and clears the day.
- **Vault** — the user-configured root of the on-disk Markdown file tree.
- **Cursor** — the keyboard-focus position within a pane (moved by click or keys).

## Todo item axes

- **Status** — `Inbox → Ongoing → Doing → Waiting → Done`.
- **Horizon** — `Today / Week / Someday` (tabs) plus `Cold` (an active horizon
  reached by its own icon, not a tab) and the terminal `Archived`.
