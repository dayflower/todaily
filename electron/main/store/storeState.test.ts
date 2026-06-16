import { describe, expect, test } from "vitest";
import type { MeetingItem } from "../../../client/domain/types";
import { emptyBlob, type PersistedBlob } from "./fileStore";
import { makeStoreState } from "./storeState";

const meeting = (over: Partial<MeetingItem> = {}): MeetingItem => ({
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
  test("backfills `tags` for a meeting persisted before the field existed", () => {
    // A pre-schema-6 meeting reads back without `tags` (no migration); cast to
    // simulate the missing field the runtime defense guards against.
    const legacy = meeting();
    delete (legacy as { tags?: string[] }).tags;

    const state = makeStoreState(blob({ meetings: [legacy] }));

    expect(state.meetings[0].tags).toEqual([]);
  });

  test("keeps existing meeting tags untouched", () => {
    const tagged = meeting({ tags: ["work", "review"] });

    const state = makeStoreState(blob({ meetings: [tagged] }));

    expect(state.meetings[0].tags).toEqual(["work", "review"]);
  });

  test("defends a blob written before `sessionStartedAt` existed", () => {
    const legacy = blob();
    delete (legacy as { sessionStartedAt?: string | null }).sessionStartedAt;

    const state = makeStoreState(legacy);

    expect(state.sessionStartedAt).toBeNull();
  });
});
