import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { goBack, goForward, navigate, useRoute } from "./useRoute";

// The history-aware hash router: `navigate` pushes, `goBack`/`goForward` walk the
// native history, and `canGoBack`/`canGoForward` are derived from a monotonic
// index in `history.state` (the crux of enabling the › button, which has no web
// API). Reset between navigations is awkward (window.history + the module-level
// high-water mark are shared), so this drives ONE deterministic sequence in a
// single render and pins the relative transitions.

// A tiny consumer that surfaces the route's hash + can-flags as DOM text.
function Probe() {
  const { hash, canGoBack, canGoForward } = useRoute();
  return (
    <div>
      <span data-testid="hash">{hash || "(empty)"}</span>
      <span data-testid="back">{String(canGoBack)}</span>
      <span data-testid="fwd">{String(canGoForward)}</span>
    </div>
  );
}

function read() {
  const get = (id: string) =>
    document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "";
  return { hash: get("hash"), back: get("back"), fwd: get("fwd") };
}

// Poll until the async popstate / navigate event has settled the probe.
async function settle(expected: { hash: string; back: string; fwd: string }) {
  await expect.poll(read).toEqual(expected);
}

test("navigate / goBack / goForward drive the history index + can-flags", async () => {
  await render(<Probe />);

  // Fresh page: base entry, nothing behind or ahead.
  await settle({ hash: "(empty)", back: "false", fwd: "false" });

  // Push two pages — each push truncates any forward stack.
  navigate("#/item/a");
  await settle({ hash: "#/item/a", back: "true", fwd: "false" });
  navigate("#/wiki/b");
  await settle({ hash: "#/wiki/b", back: "true", fwd: "false" });

  // Walk back through the chain: forward becomes available.
  goBack();
  await settle({ hash: "#/item/a", back: "true", fwd: "true" });
  goBack();
  await settle({ hash: "(empty)", back: "false", fwd: "true" });

  // Forward again re-enters the chain.
  goForward();
  await settle({ hash: "#/item/a", back: "true", fwd: "true" });

  // A fresh push from the middle discards the forward stack.
  navigate("#/tag/c");
  await settle({ hash: "#/tag/c", back: "true", fwd: "false" });
});
