import { describe, expect, test } from "vitest";
import {
  curatedSystemEntries,
  dailyTaskDoneEntry,
  dailyTaskStarEntry,
  wikiCreatedEntry,
  wikiDeletedEntry,
} from "./events";
import type { DailyTask, TodoItem } from "./types";

const AT = "2026-06-06T12:00:00+09:00";

function makeItem(overrides: Partial<TodoItem> = {}): TodoItem {
  return {
    id: "i1",
    title: "Title",
    description: "Detail",
    notes: "",
    logs: [],
    status: "inbox",
    horizon: "today",
    archivedAt: null,
    waitingSince: null,
    completedAt: null,
    droppedAt: null,
    starred: false,
    urgent: false,
    important: false,
    size: "M",
    due: null,
    tags: ["work"],
    parentId: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function makeDailyTask(overrides: Partial<DailyTask> = {}): DailyTask {
  return {
    id: "m1",
    title: "Standup",
    done: false,
    completedAt: null,
    notes: "",
    starred: false,
    tags: [],
    logs: [],
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

describe("curatedSystemEntries", () => {
  test("created → item.created entry carrying the title and link", () => {
    const entries = curatedSystemEntries(null, makeItem(), AT);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: "system",
      type: "item.created",
      message: "Created task 'Title' in Today",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
      createdAt: AT,
    });
    expect(entries[0]?.id).toBeTruthy();
  });

  test("deleted → item.deleted entry carrying the title and link", () => {
    const entries = curatedSystemEntries(makeItem(), null, AT);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.deleted",
      message: "Deleted task 'Title'",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("created untitled → no entry (deferred to the first rename)", () => {
    expect(curatedSystemEntries(null, makeItem({ title: "" }), AT)).toEqual([]);
    expect(curatedSystemEntries(null, makeItem({ title: "  " }), AT)).toEqual(
      [],
    );
  });

  test("untitled item deleted → no entry (its create never logged)", () => {
    expect(curatedSystemEntries(makeItem({ title: "" }), null, AT)).toEqual([]);
  });

  test("untitled → titled rename emits the deferred item.created", () => {
    const entries = curatedSystemEntries(
      makeItem({ title: "" }),
      makeItem({ title: "Now named" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.created",
      message: "Created task 'Now named' in Today",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Now named",
    });
  });

  test("no milestone change → no entries", () => {
    expect(curatedSystemEntries(makeItem(), makeItem(), AT)).toEqual([]);
  });

  test("non-milestone field edits produce no entries", () => {
    const prev = makeItem();
    const next = makeItem({
      title: "Renamed",
      description: "changed",
      size: "L",
      notes: "changed",
      logs: [{ kind: "comment", id: "c1", body: "x", createdAt: AT }],
      updatedAt: "2026-06-07T00:00:00+09:00",
    });
    expect(curatedSystemEntries(prev, next, AT)).toEqual([]);
  });

  test("starring / unstarring emits an item.starred entry on every toggle", () => {
    const starred = curatedSystemEntries(
      makeItem({ starred: false }),
      makeItem({ starred: true }),
      AT,
    );
    expect(starred).toHaveLength(1);
    expect(starred[0]).toMatchObject({
      type: "item.starred",
      message: "Starred task 'Title'",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });

    const unstarred = curatedSystemEntries(
      makeItem({ starred: true }),
      makeItem({ starred: false }),
      AT,
    );
    expect(unstarred).toHaveLength(1);
    expect(unstarred[0]).toMatchObject({
      type: "item.starred",
      message: "Unstarred task 'Title'",
    });

    // No change → no entry.
    expect(
      curatedSystemEntries(
        makeItem({ starred: true }),
        makeItem({ starred: true }),
        AT,
      ),
    ).toEqual([]);

    // Skipped while untitled, like create / tags.
    expect(
      curatedSystemEntries(
        makeItem({ title: "", starred: false }),
        makeItem({ title: "", starred: true }),
        AT,
      ),
    ).toEqual([]);
  });

  test("a tag-set change emits an item.tags entry; a reorder does not", () => {
    const added = curatedSystemEntries(
      makeItem({ tags: ["work"] }),
      makeItem({ tags: ["work", "design"] }),
      AT,
    );
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      type: "item.tags",
      message: "Changed tags of task 'Title' to #work #design",
      link: { kind: "item", id: "i1" },
    });

    const cleared = curatedSystemEntries(
      makeItem({ tags: ["work"] }),
      makeItem({ tags: [] }),
      AT,
    );
    expect(cleared[0]).toMatchObject({
      type: "item.tags",
      message: "Changed tags of task 'Title' cleared",
    });

    // A pure reorder is not a milestone.
    expect(
      curatedSystemEntries(
        makeItem({ tags: ["a", "b"] }),
        makeItem({ tags: ["b", "a"] }),
        AT,
      ),
    ).toEqual([]);
  });

  test("status → done emits a single item.done entry", () => {
    const entries = curatedSystemEntries(
      makeItem(),
      makeItem({ status: "done" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.done",
      message: "Marked task 'Title' as Done (was Inbox)",
    });
  });

  test("status change other than → done emits a single item.status entry", () => {
    const entries = curatedSystemEntries(
      makeItem(),
      makeItem({ status: "ongoing" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.status",
      message: "Changed task 'Title' status to Ongoing (was Inbox)",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("already-done item leaving done emits a single item.status entry", () => {
    const prev = makeItem({ status: "done" });
    const entries = curatedSystemEntries(
      prev,
      makeItem({ status: "inbox" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.status",
      message: "Changed task 'Title' status to Inbox (was Done)",
    });
  });

  test("horizon → archived emits a single item.archived entry", () => {
    const entries = curatedSystemEntries(
      makeItem(),
      makeItem({ horizon: "archived" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.archived",
      message: "Archived task 'Title'",
    });
  });

  test("active → active horizon move emits a single item.horizon entry", () => {
    const entries = curatedSystemEntries(
      makeItem(),
      makeItem({ horizon: "week" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.horizon",
      message: "Moved task 'Title' to Week",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("archived → active emits a single item.restored entry", () => {
    const entries = curatedSystemEntries(
      makeItem({ horizon: "archived" }),
      makeItem({ horizon: "someday" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.restored",
      message: "Restored task 'Title' to Someday",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("subtask → top level emits a single item.promoted entry", () => {
    const entries = curatedSystemEntries(
      makeItem({ parentId: "p1" }),
      makeItem({ parentId: null }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.promoted",
      message: "Promoted task 'Title' to top level",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("assigning a parent (top level → child) emits a single item.nested entry", () => {
    const entries = curatedSystemEntries(
      makeItem({ parentId: null }),
      makeItem({ parentId: "p1" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "item.nested",
      message: "Made task 'Title' a subtask",
      link: { kind: "item", id: "i1" },
      subjectTitle: "Title",
    });
  });

  test("re-parenting (child → different parent) emits a single item.nested entry", () => {
    const entries = curatedSystemEntries(
      makeItem({ parentId: "p1" }),
      makeItem({ parentId: "p2" }),
      AT,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ type: "item.nested" });
  });

  test("done + archived in one update emits both milestones", () => {
    const entries = curatedSystemEntries(
      makeItem(),
      makeItem({ status: "done", horizon: "archived" }),
      AT,
    );
    expect(entries.map((e) => e.type).sort()).toEqual([
      "item.archived",
      "item.done",
    ]);
  });

  test("ids are unique across calls", () => {
    const a = curatedSystemEntries(null, makeItem(), AT)[0];
    const b = curatedSystemEntries(null, makeItem(), AT)[0];
    expect(a?.id).not.toBe(b?.id);
  });
});

describe("wikiCreatedEntry", () => {
  test("renders a wiki.created system entry linking the page by name", () => {
    const entry = wikiCreatedEntry("Project Plan", AT);
    expect(entry).toMatchObject({
      kind: "system",
      type: "wiki.created",
      message: "Created wiki page 'Project Plan'",
      link: { kind: "wiki", id: "Project Plan" },
      subjectTitle: "Project Plan",
      createdAt: AT,
    });
    expect(entry.id).toBeTruthy();
  });
});

describe("wikiDeletedEntry", () => {
  test("renders a wiki.deleted system entry with no link", () => {
    const entry = wikiDeletedEntry("Project Plan", AT);
    expect(entry).toMatchObject({
      kind: "system",
      type: "wiki.deleted",
      message: "Deleted wiki page 'Project Plan'",
      link: null,
      subjectTitle: "Project Plan",
      createdAt: AT,
    });
    expect(entry.id).toBeTruthy();
  });
});

describe("dailyTaskDoneEntry", () => {
  test("renders a daily task.done system entry linking the dailyTask", () => {
    const entry = dailyTaskDoneEntry(makeDailyTask(), AT);
    expect(entry).toMatchObject({
      kind: "system",
      type: "daily-task.done",
      message: "Completed daily task 'Standup'",
      link: { kind: "daily-task", id: "m1" },
      subjectTitle: "Standup",
      createdAt: AT,
    });
    expect(entry.id).toBeTruthy();
  });
});

describe("dailyTaskStarEntry", () => {
  test("renders a daily-task.starred entry, phrased by the starred value", () => {
    const starred = dailyTaskStarEntry(makeDailyTask({ starred: true }), AT);
    expect(starred).toMatchObject({
      kind: "system",
      type: "daily-task.starred",
      message: "Starred daily task 'Standup'",
      link: { kind: "daily-task", id: "m1" },
      subjectTitle: "Standup",
      createdAt: AT,
    });
    expect(starred.id).toBeTruthy();

    const unstarred = dailyTaskStarEntry(makeDailyTask({ starred: false }), AT);
    expect(unstarred.message).toBe("Unstarred daily task 'Standup'");
  });
});
