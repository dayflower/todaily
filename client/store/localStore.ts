// LocalStore — localStorage-backed demo store (SPEC §6.4).
//
// **Currently spec'd out** (PLAN-ELECTRON Phase 2 / §10): the GitHub Pages demo
// is not built yet, so this is a compile-only stub that marks the seam. When the
// demo is revived it becomes the real thing — same shared `diffItem` /
// event-append logic as the main `service`, persisting the JSON blob to a
// namespaced localStorage key. Until then selectStore() never returns it.

import type {
  ExportSummary,
  Item,
  ItemEvent,
  LogEntry,
  NewItem,
  TimelineEntry,
  TodoClient,
} from "./types";

const SPEC_OUT =
  "LocalStore is spec'd out (SPEC §6.4) — the localStorage demo is not built yet.";

export class LocalStore implements TodoClient {
  list(): Promise<Item[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  get(_id: string): Promise<Item | null> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  events(_itemId: string): Promise<ItemEvent[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  create(_input: NewItem): Promise<Item> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  update(_id: string, _patch: Partial<Item>): Promise<Item> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  remove(_id: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  reorder(_orderedIds: string[]): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  archiveDone(): Promise<Item[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // Export is a no-op in the `local` demo (no filesystem) — SPEC §6.4 / §8.
  export(): Promise<ExportSummary | null> {
    return Promise.resolve(null);
  }
  // Activity log (SPEC §3.7 / §5.10) — spec'd out with the rest of the demo.
  timeline(): Promise<TimelineEntry[]> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  appendLog(_body: string): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  editLog(_id: string, _body: string): Promise<LogEntry> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  removeLog(_id: string): Promise<void> {
    return Promise.reject(new Error(SPEC_OUT));
  }
  // No filesystem in the demo — clears nothing, returns null (SPEC §6.4).
  endOfDay(): Promise<ExportSummary | null> {
    return Promise.resolve(null);
  }
  // No external mutations in the demo, so nothing to notify.
  subscribe(_onChange: () => void): () => void {
    return () => {};
  }
  // No global hotkey in the browser demo — nothing to subscribe to.
  onFocusCapture(_onCapture: () => void): () => void {
    return () => {};
  }
}
