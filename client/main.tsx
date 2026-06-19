/**
 * Entry point for the React renderer. Mounts <App /> on #root. HMR / Fast
 * Refresh is handled by @vitejs/plugin-react — no manual import.meta.hot wiring.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ConfirmProvider } from "./contexts/ConfirmContext";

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
