// In-memory TodoClient — the test/dev/demo store.
//
// Holds the day's working set in memory (seeded from client/mock/data.ts) and
// delegates every shared mutation to the same pure core the Electron main
// process uses (client/domain/storeCore.ts), so "same behavior in every mode"
// holds by construction. This is `InMemoryClientBase` with no persistence: the
// core's `persist` stays the base's no-op (nothing is written), so this file is
// just the seed-from-mock-data constructor and the `restore` error message.

import type { StoreState } from "../domain/storeCore";
import type { TodoItem } from "../domain/types";
import { clone } from "../domain/util";
import { seedItems } from "../mock/data";
import { InMemoryClientBase } from "./inMemoryClientBase";

export class MemoryStore extends InMemoryClientBase {
  constructor(seed: TodoItem[] = seedItems) {
    const state: StoreState = {
      items: clone(seed),
      logs: [],
      dailyTasks: [],
      notes: "",
      sessionStartedAt: null,
      lastSessionDay: null,
      undoSnapshot: null,
    };
    super(state);
  }

  // No vault in memory mode.
  async restore(_id: string): Promise<TodoItem> {
    throw new Error("MemoryStore.restore: no vault in memory mode");
  }
}
