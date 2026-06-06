// The storage seam (SPEC §4.1). One interface, swappable implementations chosen
// at build time (memory now; `ipc` / `local` later). The renderer talks ONLY to
// this — never to fetch / localStorage / ipcRenderer directly (SPEC §4.4).

import type { ItemEvent } from "../domain/events";
import type { Item, NewItem } from "../domain/types";

export type { Item, ItemEvent, NewItem };

export interface TodoStore {
  // Reads — the app loads everything and filters/sorts client-side (fine for a
  // single-user dataset).
  list(): Promise<Item[]>;
  get(id: string): Promise<Item | null>;
  events(itemId: string): Promise<ItemEvent[]>;

  // Writes — each write also records the appropriate ItemEvent(s) via the
  // shared domain `diffItem`, so behavior matches across every mode.
  create(input: NewItem): Promise<Item>;
  update(id: string, patch: Partial<Item>): Promise<Item>;
  remove(id: string): Promise<void>;

  // Reorder top-level siblings; pass the full top-level id order (SPEC §5.3 —
  // a full rewrite per drop is fine for a single user).
  reorder(orderedIds: string[]): Promise<void>;
}
