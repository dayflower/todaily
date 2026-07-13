import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";
import { App } from "../App";
import { ConfirmProvider } from "../contexts/ConfirmContext";

// Characterization (golden-master) tests for the keyboard navigation wired up by
// useKeyboardNavigation characterization tests. They drive the REAL <App /> in a
// browser (memory store, seeded from client/mock/data.ts) and pin the OBSERVABLE
// focus/cursor behavior so the Phase 5c hook split can be proven not to change it.
//
// They assert two DOM-derived signals only:
//   - the active keyboard region — `activeRegion()` below — read from the focused
//     pane (composer) or the `border-primary-400` edge App paints on the active
//     pane. `data-pane="main"` is the board on the Todo route and the page body on
//     an overlay route; `data-pane="sub"` is the center Activity timeline on every
//     route (Todo / Notes AND the detail pages); the right-column Comments pane
//     carries its own `data-pane="comments"`.
//   - the cursor ring — `ringedId()` — the single `.ring-primary-300` in the tree,
//     mapped back to whichever cursor id (board / kanban card / comment) carries it.

const RING = "ring-primary-300";

// The one active cursor is the only `.ring-primary-300` in the tree (App only
// passes the cursor id to the active cursor region). Map it to its nearest
// cursor-id ancestor of the requested kind, or null when no cursor is armed
// (the ring stays off until the first arrow after a Tab / pointer focus).
function ringedId(attr: string): string | null {
  return (
    document
      .querySelector(`.${RING}`)
      ?.closest(`[${attr}]`)
      ?.getAttribute(attr) ?? null
  );
}

// The active keyboard region as a `data-pane` name: a composer (center capture or
// the right-column comment composer) when it holds real focus, otherwise the pane
// wearing the `border-primary-400` active edge.
function activeRegion(): string | null {
  const focused = (document.activeElement as HTMLElement | null)?.closest?.(
    "[data-pane]",
  );
  const dp = focused?.getAttribute("data-pane");
  if (dp === "composer" || dp === "comment-composer") return dp;
  const bordered = document.querySelector(".border-primary-400");
  return bordered?.closest("[data-pane]")?.getAttribute("data-pane") ?? null;
}

const press = (seq: string) => userEvent.keyboard(seq);

beforeEach(() => {
  // App persists pane prefs to localStorage and routes through the hash; reset
  // both so each test starts from the default layout on the board route.
  localStorage.clear();
  location.hash = "";
});
afterEach(() => cleanup());

// Render the app, wait for the seeded board to paint, and settle on the known
// starting state: the composer auto-focuses on launch (the single capture
// surface), so every test begins with the composer as the active region.
async function renderApp() {
  const screen = await render(
    <ConfirmProvider>
      <App />
    </ConfirmProvider>,
  );
  await expect
    .element(screen.getByText("Send back the manuscript review"))
    .toBeVisible();
  await expect.poll(activeRegion).toBe("composer");
  return screen;
}

describe("pane cycling (Tab / Shift+Tab)", () => {
  // The four visible panes cycle in the fixed order board → timeline → composer
  // → dailyTask (DOM: main → sub → composer → dailyTask). Tab into board/timeline/
  // dailyTask paints the active edge but leaves the ring off; Tab into the composer
  // moves real focus there.
  test("Tab cycles forward through the visible panes and wraps", async () => {
    await renderApp(); // starts on composer

    await press("{Tab}");
    expect(activeRegion()).toBe("daily-task");
    await press("{Tab}");
    expect(activeRegion()).toBe("main"); // board
    await press("{Tab}");
    expect(activeRegion()).toBe("sub"); // timeline
    await press("{Tab}");
    expect(activeRegion()).toBe("composer"); // wrapped back
  });

  test("Shift+Tab cycles backward through the visible panes", async () => {
    await renderApp(); // starts on composer

    await press("{Shift>}{Tab}{/Shift}");
    expect(activeRegion()).toBe("sub"); // timeline
    await press("{Shift>}{Tab}{/Shift}");
    expect(activeRegion()).toBe("main"); // board
    await press("{Shift>}{Tab}{/Shift}");
    expect(activeRegion()).toBe("daily-task");
    await press("{Shift>}{Tab}{/Shift}");
    expect(activeRegion()).toBe("composer"); // wrapped back
  });
});

describe("board cursor — list view", () => {
  // Seeded "today" board, top-to-bottom: items 1, 2, 3, 9.
  test("ArrowDown reveals then advances; ArrowUp clamps at the top", async () => {
    await renderApp();
    await press("{Tab}{Tab}"); // composer → dailyTask → board

    // The ring is off after Tab; the first arrow reveals it in place at the
    // seeded (first) row rather than moving.
    expect(ringedId("data-cursor-id")).toBeNull();
    await press("{ArrowDown}");
    expect(ringedId("data-cursor-id")).toBe("1");

    // The board is the top of the vertical stack — ArrowUp at the first row
    // clamps (it does not cross up).
    await press("{ArrowUp}");
    expect(ringedId("data-cursor-id")).toBe("1");

    await press("{ArrowDown}{ArrowDown}");
    expect(ringedId("data-cursor-id")).toBe("3");
    expect(activeRegion()).toBe("main");
  });
});

describe("board cursor — kanban view", () => {
  // ⌘⇧V switches list ↔ kanban. The kanban grid orders cards by status column:
  // 2 (inbox) and 1 (doing) sit in adjacent columns.
  test("Cmd+Shift+V switches to kanban; arrows move across the grid", async () => {
    await renderApp();
    await press("{Meta>}{Shift>}v{/Shift}{/Meta}");
    await expect
      .poll(() => document.querySelectorAll("[data-card-cursor-id]").length)
      .toBeGreaterThan(0);

    await press("{Tab}{Tab}"); // composer → dailyTask → board
    await press("{ArrowDown}"); // reveal the grid cursor in place
    expect(ringedId("data-card-cursor-id")).toBe("2");

    await press("{ArrowRight}"); // step into the next status column
    expect(ringedId("data-card-cursor-id")).toBe("1");
    expect(activeRegion()).toBe("main");
  });
});

describe("center Activity pane + comments — item detail", () => {
  // Item 1 carries one comment (c1). The detail route now mounts the day's
  // Activity timeline as the center Sub pane (data-pane="sub") below the body, with
  // the item's Comments in the right column (its own data-pane="comments"). Landing
  // settles on the page body ("main"); the center column crosses main ↔ timeline ↔
  // composer, and Comments is a side region reached by click.
  test("detail lands on the body; the center Activity composer crosses up to the timeline", async () => {
    await renderApp();
    location.hash = "#/item/1";
    // Both panes are on screen: the center timeline (sub) and the right comments.
    await expect
      .poll(() => document.querySelector('[data-pane="sub"]') !== null)
      .toBe(true);
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    await expect.poll(activeRegion).toBe("main"); // page body

    // The center capture composer sits below the Activity timeline; focusing it
    // and pressing ↑ at its top crosses up into the timeline (data-pane="sub"),
    // exactly like the board route — proving the center column is main↔sub↔composer.
    document
      .querySelector<HTMLElement>(
        '[data-pane="composer"] [contenteditable="true"]',
      )
      ?.focus();
    await expect.poll(activeRegion).toBe("composer");
    await press("{ArrowUp}");
    expect(activeRegion()).toBe("sub"); // the center Activity timeline
  });

  // The Comments pane is a right-column side region now (data-pane="comments"):
  // clicking it makes Comments the active region.
  test("clicking a comment activates the Comments region", async () => {
    await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    const comment = document.querySelector<HTMLElement>(
      "[data-comment-cursor-id]",
    );
    if (comment) await userEvent.click(comment);
    await expect.poll(activeRegion).toBe("comments");
  });

  // The comment composer is its own Tab stop after the Comments list, mirroring
  // how the center timeline's composer follows the timeline.
  test("Tab from Comments moves focus into the comment composer", async () => {
    await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    const comment = document.querySelector<HTMLElement>(
      "[data-comment-cursor-id]",
    );
    if (comment) await userEvent.click(comment);
    await expect.poll(activeRegion).toBe("comments");

    await press("{Tab}"); // Comments list → its composer
    await expect.poll(activeRegion).toBe("comment-composer");
    // Real focus landed inside the comment composer's editor.
    expect(
      document.activeElement?.closest('[data-pane="comment-composer"]'),
    ).not.toBeNull();
  });

  // Arrow keys cross out of the Comments list like the timeline does (item 1 has a
  // single comment c1, so it's both the top and bottom stop).
  test("ArrowDown at the bottom of Comments crosses into its composer", async () => {
    await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    const comment = document.querySelector<HTMLElement>(
      "[data-comment-cursor-id]",
    );
    if (comment) await userEvent.click(comment);
    await expect.poll(activeRegion).toBe("comments");

    await press("{ArrowDown}"); // bottom of Comments → down into its composer
    await expect.poll(activeRegion).toBe("comment-composer");
  });

  test("ArrowUp at the top of Comments crosses up into Daily tasks", async () => {
    await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    const comment = document.querySelector<HTMLElement>(
      "[data-comment-cursor-id]",
    );
    if (comment) await userEvent.click(comment);
    await expect.poll(activeRegion).toBe("comments");

    await press("{ArrowUp}"); // top of Comments → up into Daily tasks
    await expect.poll(activeRegion).toBe("daily-task");
  });

  test("the comment composer ↑ at its top returns to the Comments list", async () => {
    await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    // Click into the composer editor (a real caret) so ↑ exits at the first line.
    const editor = document.querySelector<HTMLElement>(
      '[data-pane="comment-composer"] [contenteditable="true"]',
    );
    if (editor) await userEvent.click(editor);
    await expect.poll(activeRegion).toBe("comment-composer");

    await press("{ArrowUp}"); // composer ↑ at top → up into the Comments list
    await expect.poll(activeRegion).toBe("comments");
  });
});

describe("composer ArrowUp return", () => {
  // ArrowUp at the composer's first line crosses up out of the composer into the
  // sub pane above it (the timeline on the board route).
  test("ArrowUp from the composer returns to the sub pane", async () => {
    await renderApp(); // composer holds focus on launch
    expect(activeRegion()).toBe("composer");

    await press("{ArrowUp}");
    expect(activeRegion()).toBe("sub"); // timeline
  });
});

describe("escape hierarchy", () => {
  // Escape closes the topmost overlay first (here a detail route), restoring the
  // board; with nothing open it blurs the focused pane — dropping the active edge
  // and the cursor ring while retaining the region underneath.
  test("Escape on a detail route returns to the board", async () => {
    const screen = await renderApp();
    location.hash = "#/item/1";
    await expect
      .poll(() => document.querySelectorAll("[data-comment-cursor-id]").length)
      .toBeGreaterThan(0);
    await expect.poll(activeRegion).toBe("main"); // the page body

    await press("{Escape}"); // close the detail overlay → back to the board
    await expect
      .element(screen.getByText("Send back the manuscript review"))
      .toBeVisible(); // board content is back on screen
    // Returning to the board route re-mounts and auto-focuses the activity-log
    // composer, so the active region settles there (matching the launch state).
    await expect.poll(activeRegion).toBe("composer");
  });

  test("Escape with nothing open blurs the focused pane", async () => {
    await renderApp();
    await press("{Tab}{Tab}"); // composer → dailyTask → board
    await press("{ArrowDown}"); // arm the board cursor ring
    expect(activeRegion()).toBe("main");
    expect(ringedId("data-cursor-id")).toBe("1");

    await press("{Escape}"); // nothing open → blur the pane (keep the region)
    expect(activeRegion()).toBeNull(); // active edge dropped
    expect(ringedId("data-cursor-id")).toBeNull(); // ring dropped
  });
});
