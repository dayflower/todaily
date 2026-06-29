/**
 * Entry point for the React renderer. Mounts <App /> on #root. HMR / Fast
 * Refresh is handled by @vitejs/plugin-react — no manual import.meta.hot wiring.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ConfirmProvider } from "./contexts/ConfirmContext";
import { applyTheme, cachedTheme } from "./lib/themeRuntime";

// Paint in the last-used theme before mounting so the window doesn't flash the
// default colors while the real `theme` setting loads async (App reconciles it).
applyTheme(cachedTheme());

const elem = document.getElementById("root");
if (!elem) {
  throw new Error("Root element #root not found");
}

createRoot(elem).render(
  <StrictMode>
    <ConfirmProvider>
      <App />
    </ConfirmProvider>
  </StrictMode>,
);
