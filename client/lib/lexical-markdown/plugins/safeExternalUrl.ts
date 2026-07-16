// Scheme allowlist for opening a link's URL. Markdown link/auto-link URLs are
// arbitrary user text, so a note could carry `javascript:`/`data:`/`file:` — we
// only ever hand `http`/`https`/`mailto` to `window.open`. In Electron the main
// process already denies every `window.open` and shells out only `https?://`, so
// this keeps the safety property local to the code emitting the navigation (and
// protects the web/HTTP target, which has no such main-process guard).
export function openExternalUrl(url: string): void {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    return; // Not a parseable absolute URL — never open it.
  }
  if (protocol === "http:" || protocol === "https:" || protocol === "mailto:") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
