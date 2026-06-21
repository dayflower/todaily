// Tray integration (SPEC#storage).
//
// A menu-bar / system-tray icon that re-surfaces the window after it's been
// hidden or closed, plus a launch-at-login toggle (Phase 6 task 4 — "behind a
// setting", here the OS-persisted login-item setting). The window logic lives in
// the caller via `TrayHandlers`; this module only builds the icon + menu.

import { app, Menu, nativeImage, Tray } from "electron";
// Generated from icons/tray.svg by `npm run gen:icons` (22px, the menu-bar
// height, + a `@2x` 44px sibling that macOS auto-selects on Retina).
// `?asset&asarUnpack` resolves to an
// on-disk path in dev and the packaged app. The `Template` filename suffix marks
// it as a template image so macOS tints it for light/dark menu bars.
import trayIcon from "../../../resources/trayTemplate.png?asset&asarUnpack";

export interface TrayHandlers {
  // Bring the window forward (creating it if it was closed), then focus it.
  show: () => void;
  // Toggle visibility — show if hidden/closed, hide if currently visible.
  toggle: () => void;
}

export function createTray(handlers: TrayHandlers): Tray {
  const icon = nativeImage.createFromPath(trayIcon);
  icon.setTemplateImage(true);

  const tray = new Tray(icon);
  tray.setToolTip("Todaily");

  const menu = Menu.buildFromTemplate([
    { label: "Show Todaily", click: () => handlers.show() },
    { type: "separator" },
    {
      label: "Open at Login",
      type: "checkbox",
      checked: app.getLoginItemSettings().openAtLogin,
      // Launch-at-login lives in the OS, so toggling it here is self-persisting —
      // no app-side settings store needed.
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { type: "separator" },
    { label: "Quit Todaily", role: "quit" },
  ]);
  tray.setContextMenu(menu);

  // Left-click toggles the window (Windows/Linux convention). On macOS a click
  // already opens the context menu, so leave that as the only behaviour there —
  // otherwise the click would also hide a window the user just brought forward.
  if (process.platform !== "darwin") {
    tray.on("click", () => handlers.toggle());
  }

  return tray;
}
