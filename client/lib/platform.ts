// True when running on macOS, where the renderer paints a custom unified
// titlebar (the native one is hidden — see TitleBar / electron main) and hosts
// the main column's section label there instead of in an in-pane mini-header.
// `window.todailyPlatform` is set by the preload bridge before renderer scripts
// run; it is undefined in non-Electron hosts (tests, the static demo), so this
// is false there and the in-pane headers render as before.
export const isMac = window.todailyPlatform === "darwin";
