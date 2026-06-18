import { flushSync } from "react-dom";

// Run a React state update inside a View Transition so the resulting DOM change
// animates (elements carrying a `view-transition-name` morph from their old box
// to the new one). Used for the one-shot "sink done to the bottom" reorder so
// the rows visibly slide rather than jumping.
//
// Available in Chromium (hence the Electron renderer); a no-op fallback applies
// the update synchronously where the API is missing (e.g. the jsdom/test env).
// `flushSync` forces React to commit before the transition captures the "after"
// snapshot — without it the callback returns before the DOM has changed.
type WithViewTransition = Document & {
  startViewTransition?: (cb: () => void) => unknown;
};

export function animateViewTransition(update: () => void): void {
  const doc =
    typeof document === "undefined"
      ? undefined
      : (document as WithViewTransition);
  if (doc && typeof doc.startViewTransition === "function") {
    doc.startViewTransition(() => flushSync(update));
  } else {
    update();
  }
}
