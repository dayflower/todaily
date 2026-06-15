# Glossary

Ubiquitous language for Todaily — the canonical word for each concept when
talking about the app or naming code. One concept, one word. (This is a
developer vocabulary; the UI is free to keep its own copy, e.g. the visible
"TO DO" label.)

## Layout

The window is `Rail │ center column │ Meeting pane`, where the center column is
a **Main pane** (top) over a **Sub pane** (bottom).

- **Rail** — the left vertical nav strip (mode toggles, settings, End of day).
- **Main pane** — the top of the center column; a swappable area. Shows one of:
  the board (List / Kanban), a Task item detail, daily notes, a Wiki page, or a
  Meeting item detail.
- **Sub pane** — the bottom of the center column. Holds either the **Timeline
  pane** (Todo board / daily notes) or the **Comments pane** (Task item / Wiki
  page / Meeting item detail), with the **Composer** pinned at its bottom.
- **Timeline pane** — the Sub pane in Todo / daily-notes modes: a day-scoped
  chronological stream, independent of the Main pane's content. Shows
  **Activity log** and **System log** entries.
- **Comments pane** — the Sub pane on a detail page: the entity's `logs[]`
  attached to the Main pane's Task item / Wiki page / Meeting item — threaded
  **Comment entries** interleaved with read-only **System log** milestones for
  that entity (SPEC#timeline).
- **Composer** — the input box pinned at the bottom of the Sub pane. Adds an
  Activity log when the Sub pane is the Timeline pane, or a Comment entry when
  it is the Comments pane.
- **Meeting pane** — the right-hand, day-scoped list of Meeting items.

## Entities & entries

- **Task item** — a single task (the central entity). Has a Status and a Horizon.
- **Meeting item** — a day-scoped entry in the Meeting pane.
- **Wiki page** — a standalone, named long-form page (the `[[wikilink]]` target).
- **Activity log** — a human-authored entry in the Timeline pane (via the Composer).
- **System log** — a system-generated entry in the Timeline pane (e.g. item
  created / done, meeting done). Immutable.
- **Comment entry** — a threaded human comment in a Comments pane. Lives in the
  entity's `logs[]` alongside read-only system milestones (the entity-side twin
  of a Timeline System log; dual-written on the same mutation).

## Lifecycle & interaction

- **End of day (EOD)** — exports the day's Timeline, archives done Task items,
  and clears the day.
- **Vault** — the user-configured root of the on-disk Markdown file tree.
- **Cursor** — the keyboard-focus position within a pane (moved by click or keys).

## Task item axes

- **Status** — `Inbox → Ongoing → Doing → Waiting → Done`.
- **Horizon** — `Today / Week / Someday` (tabs) plus `Cold` (an active horizon
  reached by its own icon, not a tab) and the terminal `Archived`.
