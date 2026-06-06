// Native OS notifications (PLAN-ELECTRON Phase 6, SPEC §7).
//
// A one-line wrapper over Electron's Notification so the rest of main can fire
// an OS-level notice without each call site re-checking support. Used for
// discrete, batch outcomes (e.g. end-of-day archive) that warrant a persistent,
// notification-center entry beyond the in-app transient toast.

import { Notification } from "electron";

export function notify(title: string, body: string): void {
  if (!Notification.isSupported()) return;
  new Notification({ title, body }).show();
}
