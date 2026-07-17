import type { MutableRefObject } from "react";
import type { NewTodoItem, Status } from "../domain/types";

// Defaults for the store-owned `NewTodoItem` shape; callers fill title / status
// and override the rest. `horizon` defaults to `today` (the Composer's landing
// horizon); the subitem path overrides it to inherit the parent's.
export function draftOf(
  over: Partial<NewTodoItem> & { title: string; status: Status },
): NewTodoItem {
  return {
    description: "",
    notes: "",
    logs: [],
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    completedAt: null,
    droppedAt: null,
    starred: false,
    urgent: false,
    important: false,
    size: null,
    due: null,
    tags: [],
    parentId: null,
    ...over,
  };
}

// Build the two factories that cover most optimistic mutators over an entity
// list: `fieldMutator` sets one scalar field to its argument; `entityMutator`
// derives the change from the current record (return null to no-op — target
// missing, or nothing actually changed). Both read the live ref (no stale
// closure) and route through the entity's optimistic `patch`. Item and dailyTask
// share this; bind it once per entity.
export function makeMutatorFactories<T extends { id: string }>(
  ref: MutableRefObject<T[]>,
  patch: (id: string, change: Partial<T>) => void,
) {
  const fieldMutator =
    <K extends keyof T>(field: K) =>
    (id: string, value: T[K]) =>
      patch(id, { [field]: value } as unknown as Partial<T>);
  const entityMutator =
    <A extends unknown[]>(build: (e: T, ...args: A) => Partial<T> | null) =>
    (id: string, ...args: A) => {
      const e = ref.current.find((x) => x.id === id);
      if (!e) return;
      const change = build(e, ...args);
      if (change) patch(id, change);
    };
  return { fieldMutator, entityMutator };
}

// Tag add/remove are identical across entities with a `tags: string[]` field;
// build both from one entity's `entityMutator` (above) so item & dailyTask share
// one true implementation. After `storeState` backfills `tags`, no `?? []` is
// needed. `addTag` no-ops on a duplicate; `removeTag` drops the tag.
export function makeTagMutators<T extends { id: string; tags: string[] }>(
  entityMutator: <A extends unknown[]>(
    build: (e: T, ...args: A) => Partial<T> | null,
  ) => (id: string, ...args: A) => void,
) {
  const addTag = entityMutator((e: T, tag: string) =>
    e.tags.includes(tag) ? null : ({ tags: [...e.tags, tag] } as Partial<T>),
  );
  const removeTag = entityMutator(
    (e: T, tag: string) =>
      ({ tags: e.tags.filter((t) => t !== tag) }) as Partial<T>,
  );
  return { addTag, removeTag };
}
