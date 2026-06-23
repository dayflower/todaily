// Application menu.
//
// Replaces Electron's default menu (whose stock View menu — Reload / Toggle
// Developer Tools / Zoom — advertises that this is an Electron app) with a
// minimal, intentional one. The developer-only items (reload, DevTools) are
// hidden from packaged builds and only appear when:
//   - running `npm run dev` (electron-vite sets ELECTRON_RENDERER_URL), or
//   - a packaged build is launched with TODAILY_DEVTOOLS=1 (consistent with the
//     TODAILY_STORAGE build flag).
// Note: on macOS, env vars only reach the app when launched from a terminal
// (Finder/Dock launches don't inherit the shell environment).

import { app, Menu, type MenuItemConstructorOptions } from "electron";

export interface AppMenuHandlers {
  // Open the renderer's settings overlay (the app-menu "Settings…" item). On
  // macOS, Preferences belongs in the app menu — the in-app ⌘, shortcut alone
  // isn't discoverable. Sent to the renderer over `todaily:open-settings`.
  openSettings: () => void;
}

// Show the developer menu in dev, or in a packaged build when explicitly opted
// in. `ELECTRON_RENDERER_URL` is present only under `npm run dev` (see
// createWindow), matching the dev-detection used elsewhere in main.
function showDevMenu(): boolean {
  return (
    Boolean(process.env.ELECTRON_RENDERER_URL) ||
    process.env.TODAILY_DEVTOOLS === "1"
  );
}

export function installAppMenu(handlers: AppMenuHandlers): void {
  const isMac = process.platform === "darwin";

  const template: MenuItemConstructorOptions[] = [
    // macOS keeps an app-name menu no matter what; build the standard one and
    // inject "Settings…" (⌘,) where Preferences belongs. The accelerator becomes
    // the canonical handler for ⌘, on macOS — the renderer's own ⌘, shortcut
    // still drives the gear and the non-Electron HTTP target.
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const },
              { type: "separator" as const },
              {
                label: "Settings…",
                accelerator: "CmdOrCtrl+,",
                click: () => handlers.openSettings(),
              },
              { type: "separator" as const },
              { role: "services" as const },
              { type: "separator" as const },
              { role: "hide" as const },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : // Win/Linux have no app menu, so Settings (and Quit) live in File —
        // the VS Code-style home, with the same ⌘,/Ctrl+, accelerator as macOS.
        [
          {
            label: "File",
            submenu: [
              {
                label: "Settings",
                accelerator: "CmdOrCtrl+,",
                click: () => handlers.openSettings(),
              },
              { type: "separator" as const },
              { role: "quit" as const },
            ],
          } satisfies MenuItemConstructorOptions,
        ]),
    // Keep Edit so the Lexical editor's undo/redo/cut/copy/paste/selectAll
    // shortcuts stay wired to the menu.
    { role: "editMenu" },
    ...(showDevMenu()
      ? [
          {
            label: "Developer",
            submenu: [
              { role: "reload" as const },
              { role: "forceReload" as const },
              { role: "toggleDevTools" as const },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    { role: "windowMenu" },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
