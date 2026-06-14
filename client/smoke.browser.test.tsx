import { expect, test } from "vitest";
import { render } from "vitest-browser-react";

// Phase 5a smoke: the browser project boots in real Chrome and renders into the
// DOM. Replaced/expanded by the keyboard characterization tests in Phase 5b.
test("browser project renders a component into a real DOM", async () => {
  const screen = await render(<button type="button">hello</button>);
  await expect
    .element(screen.getByRole("button", { name: "hello" }))
    .toBeVisible();
});
