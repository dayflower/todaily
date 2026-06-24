import { describe, expect, test } from "vitest";
import type { DailyTask } from "../../client/domain/types";
import { emptyBlob, type PersistedBlob } from "./fileStore";
import { makeStoreState } from "./storeState";

const dailyTask = (over: Partial<DailyTask> = {}): DailyTask => ({
  id: "m-1",
  title: "Standup",
  done: false,
  completedAt: null,
  notes: "",
  starred: false,
  tags: [],
  logs: [],
  createdAt: "2026-06-14T00:00:00.000Z",
  updatedAt: "2026-06-14T00:00:00.000Z",
  ...over,
});

const blob = (over: Partial<PersistedBlob> = {}): PersistedBlob => ({
  ...emptyBlob(),
  ...over,
});

describe("makeStoreState", () => {
  test("backfills `tags` for a daily task persisted before the field existed", () => {
    // A pre-schema-6 dailyTask reads back without `tags` (no migration); cast to
    // simulate the missing field the runtime defense guards against.
    const legacy = dailyTask();
    delete (legacy as { tags?: string[] }).tags;

    const state = makeStoreState(blob({ dailyTasks: [legacy] }));

    expect(state.dailyTasks[0].tags).toEqual([]);
  });

  test("keeps existing dailyTask tags untouched", () => {
    const tagged = dailyTask({ tags: ["work", "review"] });

    const state = makeStoreState(blob({ dailyTasks: [tagged] }));

    expect(state.dailyTasks[0].tags).toEqual(["work", "review"]);
  });

  test("defends a blob written before `sessionStartedAt` existed", () => {
    const legacy = blob();
    delete (legacy as { sessionStartedAt?: string | null }).sessionStartedAt;

    const state = makeStoreState(legacy);

    expect(state.sessionStartedAt).toBeNull();
  });
});
