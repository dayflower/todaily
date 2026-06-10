import { markdownToHtml } from "./lexical-markdown";

// Copies a Markdown string to the clipboard in two flavors at once:
//   - `text/html`  — the Markdown rendered to semantic HTML (rich text), so it
//     pastes formatted into rich editors (Notion, Google Docs, mail, …).
//   - `text/plain` — the raw Markdown source, so it pastes as Markdown into
//     plain-text fields, code editors, and other Markdown tools.
//
// Falls back to writing just the Markdown text when the rich `ClipboardItem`
// path is unavailable (older hosts) or rendering throws.
export async function copyMarkdown(markdown: string): Promise<void> {
  let html: string | null = null;
  try {
    html = markdownToHtml(markdown);
  } catch {
    // Rendering failed (e.g. no DOM) — fall back to plain Markdown only.
    html = null;
  }

  if (
    html !== null &&
    typeof ClipboardItem !== "undefined" &&
    navigator.clipboard?.write
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([markdown], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Rich write rejected (permissions / unsupported type) — fall through.
    }
  }

  await navigator.clipboard.writeText(markdown);
}
