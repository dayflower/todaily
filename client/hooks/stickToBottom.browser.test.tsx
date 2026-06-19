import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";
// The real Tailwind stylesheet is required here (unlike the focus/DOM-only
// keyboard tests): this asserts real scroll geometry, which only exists once the
// app's full-height flex layout is in effect.
import "../index.css";
import { App } from "../App";
import { ConfirmProvider } from "../contexts/ConfirmContext";

// Regression: sending a tall multi-line note must leave the Timeline scrolled to
// its very bottom. The entry's read-only Lexical body lays out a few frames after
// it mounts, so a one-shot `scrollTop = scrollHeight` (fired the moment the entry
// appears) measures the not-yet-grown height and stops far short — `pinToBottom`
// in useStickToBottom re-pins across frames until the height settles. Drives the
// real <App /> in a real browser so the actual layout + editor timing apply.

const press = (seq: string) => userEvent.keyboard(seq);

beforeEach(() => {
  localStorage.clear();
  location.hash = "";
});
afterEach(() => cleanup());

async function renderApp() {
  const screen = await render(
    <ConfirmProvider>
      <App />
    </ConfirmProvider>,
  );
  await expect
    .element(screen.getByText("Send back the manuscript review"))
    .toBeVisible();
  return screen;
}

// The Timeline scroll container is the parent of the bottom-aligned <ul>.
function timelineScroller(): HTMLElement | null {
  const ul = document.querySelector("ul.justify-end");
  return (ul?.parentElement as HTMLElement) ?? null;
}

describe("Timeline auto-scroll after a multi-line send", () => {
  test("scrolls to the bottom once the tall entry has laid out", async () => {
    await renderApp(); // composer auto-focuses

    // Type a note tall enough to overflow the pane (Shift+Enter = newline with
    // the default send/newline keys), then send with plain Enter.
    const editor = document.querySelector(
      '[data-pane="composer"] [contenteditable="true"]',
    ) as HTMLElement;
    editor.focus();
    const LINES = 70;
    for (let i = 0; i < LINES; i++) {
      await press(`line ${i}`);
      if (i < LINES - 1) await press("{Shift>}{Enter}{/Shift}");
    }
    await press("{Enter}"); // send

    await expect.poll(() => document.body.textContent).toContain("line 69");

    // Let the entry's Lexical body finish laying out, then assert we ended up at
    // the bottom — and that the content actually overflows, so the check is real.
    await expect
      .poll(
        () => {
          const el = timelineScroller();
          // Not overflowing yet (content still laying out) → keep polling rather
          // than passing trivially.
          if (!el || el.scrollHeight <= el.clientHeight)
            return Number.POSITIVE_INFINITY;
          return el.scrollHeight - el.scrollTop - el.clientHeight;
        },
        { timeout: 2000 },
      )
      .toBeLessThan(8);
  });
});
