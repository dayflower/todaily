// DailyTask-registration parse (right-pane Daily tasks list).
//
// The registration popover is a plain multi-line textarea: one daily task per line.
// A leading list/checkbox marker (`- `, `* `, `+ `, `1. `, with an optional
// `[ ]` / `[x]` checkbox) is treated as decoration and stripped, so a pasted
// bulleted or checklist agenda becomes a clean list of dailyTask titles. Blank
// lines — and lines that are *only* a marker — drop out. Pure and unit-tested,
// like parseMessage.ts; the renderer maps the returned titles onto the store.

// A leading list marker (bullet or ordered) with its trailing space, optionally
// followed by a `[ ]` / `[x]` checkbox. Anchored to the start of the (already
// left-trimmed-tolerant) line; only the marker prefix is removed, not the text.
const MARKER_RE = /^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]?\]\s+)?/;

// Split a popover draft into dailyTask titles: strip the leading marker from each
// line, trim, and drop the blanks. Order is preserved (the caller reconciles the
// day's list positionally).
export function parseDailyTaskLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(MARKER_RE, "").trim())
    .filter((title) => title !== "");
}

// Render a list of dailyTask titles back into the popover textarea body — one per
// line. The inverse of `parseDailyTaskLines` for already-clean titles (no markers
// are re-added), so opening the popover shows the current day's list verbatim.
export function dailyTaskLinesToText(titles: string[]): string {
  return titles.join("\n");
}
