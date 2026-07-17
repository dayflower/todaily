import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";
import { App } from "../App";
import { ConfirmProvider } from "../contexts/ConfirmContext";

// Characterization tests for the keyboard-opened row menus — `s` (status
// MenuPill) and `v` (KebabMenu's horizon submenu) on the board cursor row.
// They drive the REAL <App /> (memory store, seeded from client/mock/data.ts)
// and pin the roving behavior the shared menu infrastructure (useSignalOpen /
// useRovingList / AnchoredMenu) must preserve: open with the highlight on the
// current value, ↑↓ rove (wrapping), Enter confirms, Escape dismisses.
//
// The memory store is a module singleton, so mutations persist across tests in
// this file: each test uses a row whose fields no earlier test has touched,
// and the one horizon move runs last.

const press = (seq: string) => userEvent.keyboard(seq);

// The roving highlight — the single persistently-tinted row inside an open
// (pop-in animated) menu. Scoped to the menu shell: `bg-slate-100` also
// appears on regular board chrome (e.g. the size pill).
const highlighted = () =>
  document.querySelector(".animate-pop-in button.bg-slate-100")?.textContent ??
  null;

// The active keyboard region (mirrors useKeyboardNavigation.browser.test.tsx):
// a composer holding real focus, else the pane wearing the active edge.
function activeRegion(): string | null {
  const focused = (document.activeElement as HTMLElement | null)?.closest?.(
    "[data-pane]",
  );
  const dp = focused?.getAttribute("data-pane");
  if (dp === "composer" || dp === "comment-composer") return dp;
  const bordered = document.querySelector(".border-primary-400");
  return bordered?.closest("[data-pane]")?.getAttribute("data-pane") ?? null;
}

const rowText = (id: string) =>
  document.querySelector(`[data-cursor-id="${id}"]`)?.textContent ?? "";

beforeEach(() => {
  localStorage.clear();
  location.hash = "";
});
afterEach(() => cleanup());

// Render the app, wait for the seeded board (row 1 "Send back the manuscript
// review", status Doing, horizon Today), then Tab to the board and arm the
// cursor on the first row.
async function renderAppOnBoard() {
  const screen = await render(
    <ConfirmProvider>
      <App />
    </ConfirmProvider>,
  );
  await expect
    .element(
      screen.getByRole("button", {
        name: "Send back the manuscript review",
        exact: true,
      }),
    )
    .toBeVisible();
  await expect.poll(activeRegion).toBe("composer");
  await press("{Tab}{Tab}{ArrowDown}"); // composer → dailyTask → board, reveal cursor
  return screen;
}

describe("keyboard row menus (s / v)", () => {
  test("s roving wraps around the option list; Escape dismisses", async () => {
    await renderAppOnBoard(); // cursor on row 1 (Doing)

    await press("s");
    // Opens highlighted on the row's current status.
    await expect.poll(highlighted).toBe("Doing");

    // Up twice from Doing: Ongoing → Inbox; once more wraps to Dropped.
    await press("{ArrowUp}{ArrowUp}");
    expect(highlighted()).toBe("Inbox");
    await press("{ArrowUp}");
    expect(highlighted()).toBe("Dropped");

    await press("{Escape}");
    expect(highlighted()).toBeNull();
  });

  test("s + Enter selects the roved-to status", async () => {
    await renderAppOnBoard();
    await press("{ArrowDown}"); // row 2 "File the expense report" (Inbox)

    await press("s");
    await expect.poll(highlighted).toBe("Inbox");
    await press("{ArrowDown}");
    expect(highlighted()).toBe("Ongoing");

    await press("{Enter}");
    // The menu is gone and the row's status pill reflects the selection.
    expect(highlighted()).toBeNull();
    await expect.poll(() => rowText("2")).toContain("Ongoing");
  });

  test("v opens the horizon submenu; Escape dismisses without a change", async () => {
    await renderAppOnBoard(); // cursor on row 1 (Today)

    await press("v");
    // Opens highlighted on the row's current horizon.
    await expect.poll(highlighted).toBe("Today");

    await press("{ArrowDown}");
    expect(highlighted()).toBe("Week");

    await press("{Escape}");
    expect(highlighted()).toBeNull();
    // No change was made — the row is still on the Today board.
    expect(rowText("1")).toContain("Send back the manuscript review");
  });

  test("v + Enter moves the row to the picked horizon", async () => {
    const screen = await renderAppOnBoard(); // cursor on row 1 (Today)

    await press("v");
    await expect.poll(highlighted).toBe("Today");
    await press("{ArrowDown}{Enter}"); // pick Week

    // The row leaves the Today board…
    await expect
      .poll(() => rowText("1"))
      .not.toContain("Send back the manuscript review");
    expect(highlighted()).toBeNull();

    // …and shows up on the Week board (Ctrl+] = next horizon: Today → Week).
    await press("{Control>}]{/Control}");
    await expect
      .element(
        screen.getByRole("button", {
          name: "Send back the manuscript review",
          exact: true,
        }),
      )
      .toBeVisible();
  });
});
