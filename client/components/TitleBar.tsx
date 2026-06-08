// macOS unified titlebar (rendered only on darwin — see App.tsx). The native
// titlebar is hidden via `titleBarStyle: "hiddenInset"` in the main process, so
// the renderer paints this full-width primary bar across the top instead. The
// whole strip is a drag region (`-webkit-app-region: drag`); the left padding
// clears the inset traffic-light buttons. Kept intentionally empty (no title
// text) for the clean, unified look.
export function TitleBar() {
  return (
    <div
      className="h-[38px] shrink-0 bg-primary-100"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    />
  );
}
