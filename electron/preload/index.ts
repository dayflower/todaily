// Preload bridge (SPEC#storage).
//
// contextIsolation + sandbox are on (electron/main/index.ts), so this is the only
// place a renderer-reachable surface can be exposed. It exposes exactly the typed
// `window.todaily` API and nothing else — every invoke method is generated from
// the shared method → channel map (client/store/channels.ts, a whitelist), and
// raw `ipcRenderer` is never handed to the renderer (security baseline,
// SPEC#persistence). The shape is checked against the shared `TodailyBridge`
// contract so the preload and the renderer's IpcStore can't drift.

import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron";
import { CHANNELS, type InvokeMethod } from "../../client/store/channels";
import type { TodailyBridge } from "../../client/store/ipcBridge";

// Subscribe to a main→renderer `send` channel, returning an unsubscribe fn so
// React effects clean up without leaking listeners. The event payload is dropped
// — these are bare "something changed" pings (SPEC#storage).
function subscribe(channel: string, cb: () => void): () => void {
  const listener = (_e: IpcRendererEvent) => cb();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Like `subscribe`, but forwards the event's payload — for pings that carry data
// (e.g. the history back/forward state, SPEC#layout).
function subscribeWith<T>(channel: string, cb: (value: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

// Every invoke method is one `ipcRenderer.invoke(channel, ...args)`, generated
// from the shared map; the return types are asserted by the TodailyBridge
// annotation below (main's dispatch table is generated from the same map).
const invokers = Object.fromEntries(
  (Object.entries(CHANNELS) as [InvokeMethod, string][]).map(
    ([method, channel]) => [
      method,
      (...args: unknown[]) => ipcRenderer.invoke(channel, ...args),
    ],
  ),
) as Pick<TodailyBridge, InvokeMethod>;

const bridge: TodailyBridge = {
  ...invokers,
  // send channels (main → renderer) — hand-wired subscriptions.
  onFocusCapture: (cb) => subscribe("todaily:focus-capture", cb),
  onOpenSettings: (cb) => subscribe("todaily:open-settings", cb),
  onStoreChanged: (cb) => subscribe("todaily:store-changed", cb),
  onHistoryState: (cb) => subscribeWith("todaily:history-state", cb),
};

contextBridge.exposeInMainWorld("todaily", bridge);

// Expose the OS platform so the renderer can adapt its chrome — e.g. drawing the
// custom unified titlebar only on macOS (where the native one is hidden).
contextBridge.exposeInMainWorld("todailyPlatform", process.platform);
