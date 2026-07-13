import { describe, expect, it } from "vitest";
import {
  type BackSnapshot,
  crossColumn,
  cycleOrder,
  decideBack,
  decideItemKeyAction,
  type KeyInput,
  type KeySnapshot,
  pickCrossPane,
  pickCyclePane,
  type Region,
  regionVisible,
  type VisibilityFlags,
} from "./keyboardDispatch";
import type { ActivityLogEntry, CommentEntry, LogEntry } from "./types";

// A fully "live" board snapshot: a focused board region with its panes visible
// and the cursor ring already armed. Individual tests override only the fields
// they exercise. Visibility flags default on so a key reaches the region under
// test; `cursorVisible` on + `paneFocusHidden` off means no `reveal` fires.
function snap(over: Partial<KeySnapshot> = {}): KeySnapshot {
  return {
    region: "board",
    settingsOpen: false,
    showHelp: false,
    paneFocusHidden: false,
    cursorVisible: true,
    boardVisible: true,
    timelineVisible: true,
    dailyTaskVisible: true,
    commentsVisible: true,
    mainOverlayVisible: true,
    boardCursorId: null,
    timelineCursorId: null,
    dailyTaskCursorId: null,
    commentCursorId: null,
    view: "list",
    boardOrder: [],
    kanbanGrid: [],
    kanbanRowMemo: 0,
    timeline: [],
    dailyTaskIds: [],
    comments: [],
    commentsReadOnly: false,
    ...over,
  };
}

function press(key: string, shiftKey = false): KeyInput {
  return { key, shiftKey };
}

function note(id: string, replies: CommentEntry[] = []): ActivityLogEntry {
  return {
    kind: "activity",
    id,
    createdAt: "",
    body: id,
    editedAt: null,
    deletedAt: null,
    replies,
  };
}

function reply(id: string): CommentEntry {
  return { id, body: id, createdAt: "" };
}

function systemLine(id: string): LogEntry {
  return {
    kind: "system",
    id,
    createdAt: "",
    type: "item.created",
    message: id,
    link: null,
    subjectTitle: null,
  };
}

function comment(id: string, replies: CommentEntry[] = []): CommentEntry {
  return { id, body: id, createdAt: "", replies };
}

describe("decideItemKeyAction — global gates", () => {
  it("returns none while Settings is open", () => {
    expect(
      decideItemKeyAction(snap({ settingsOpen: true }), press("x")),
    ).toEqual({ reveal: false, action: { type: "none" } });
  });

  it("toggles help on bare ? before any region branch", () => {
    expect(
      decideItemKeyAction(snap({ region: "timeline" }), press("?")),
    ).toEqual({ reveal: false, action: { type: "toggleHelp" } });
  });

  it("returns none for any other key while the help sheet is open", () => {
    expect(decideItemKeyAction(snap({ showHelp: true }), press("x"))).toEqual({
      reveal: false,
      action: { type: "none" },
    });
  });
});

describe("decideItemKeyAction — first-arrow reveal", () => {
  it("reveals in place (consume) when a cursor is retained and the pane is blurred", () => {
    const s = snap({
      paneFocusHidden: true,
      boardCursorId: "a",
      boardOrder: ["a", "b"],
    });
    expect(decideItemKeyAction(s, press("ArrowDown"))).toEqual({
      reveal: true,
      action: { type: "consume" },
    });
  });

  it("reveals in place when the ring is off (post-click) with a retained cursor", () => {
    const s = snap({
      cursorVisible: false,
      region: "timeline",
      timelineCursorId: "n1",
      timeline: [note("n1"), note("n2")],
    });
    expect(decideItemKeyAction(s, press("ArrowUp"))).toEqual({
      reveal: true,
      action: { type: "consume" },
    });
  });

  it("falls through (still revealing) and seeds when no cursor is retained", () => {
    const s = snap({
      cursorVisible: false,
      boardCursorId: null,
      boardOrder: ["a", "b"],
    });
    expect(decideItemKeyAction(s, press("ArrowDown"))).toEqual({
      reveal: true,
      action: { type: "setBoardCursor", id: "a" },
    });
  });

  it("does not reveal for non-arrow keys", () => {
    const s = snap({ cursorVisible: false, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("x"))).toEqual({
      reveal: false,
      action: { type: "toggleDone", id: "a" },
    });
  });
});

describe("decideItemKeyAction — composer / main regions", () => {
  it("ignores single keys in the composer region", () => {
    expect(
      decideItemKeyAction(snap({ region: "composer" }), press("x")),
    ).toEqual({ reveal: false, action: { type: "none" } });
  });

  it("crosses down out of the main pane, clamps up", () => {
    const s = snap({ region: "main" });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "crossPane",
      dir: 1,
    });
    expect(decideItemKeyAction(s, press("ArrowUp")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({ type: "none" });
  });

  it("returns none in the main region when it is off screen", () => {
    expect(
      decideItemKeyAction(
        snap({ region: "main", mainOverlayVisible: false }),
        press("ArrowDown"),
      ).action,
    ).toEqual({ type: "none" });
  });
});

describe("decideItemKeyAction — timeline region", () => {
  const tl: LogEntry[] = [note("n1", [reply("r1")]), systemLine("s1")];

  it("moves the cursor down within the flattened order", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "n1",
    });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "setTimelineCursor",
      id: "r1",
    });
  });

  it("crosses down into the composer at the bottom stop", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "s1",
    });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "crossPane",
      dir: 1,
    });
  });

  it("crosses up into the main pane at the top stop", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "n1",
    });
    expect(decideItemKeyAction(s, press("ArrowUp")).action).toEqual({
      type: "crossPane",
      dir: -1,
    });
  });

  it("edits / deletes an activity note", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "n1",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "editLog",
      id: "n1",
    });
    expect(decideItemKeyAction(s, press("Delete")).action).toEqual({
      type: "removeNote",
      id: "n1",
    });
  });

  it("opens a reply composer on a note, and on a reply targets its owning note", () => {
    const onNote = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "n1",
    });
    expect(decideItemKeyAction(onNote, press("r")).action).toEqual({
      type: "openNoteReply",
      id: "n1",
    });
    const onReply = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "r1",
    });
    expect(decideItemKeyAction(onReply, press("r")).action).toEqual({
      type: "openNoteReply",
      id: "n1",
    });
  });

  it("no-ops edit / reply on a system line but deletes it", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "s1",
    });
    // System lines are immutable as to editing — `e` / `r` are consumed no-ops.
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("r")).action).toEqual({
      type: "consume",
    });
    // ...but delete removes the milestone from the timeline (SPEC#timeline).
    expect(decideItemKeyAction(s, press("#")).action).toEqual({
      type: "removeSystemLog",
      id: "s1",
    });
    expect(decideItemKeyAction(s, press("Delete")).action).toEqual({
      type: "removeSystemLog",
      id: "s1",
    });
  });

  it("edits / deletes a reply via its owning note", () => {
    const s = snap({
      region: "timeline",
      timeline: tl,
      timelineCursorId: "r1",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "editLog",
      id: "r1",
    });
    expect(decideItemKeyAction(s, press("Delete")).action).toEqual({
      type: "removeNoteReply",
      parentId: "n1",
      id: "r1",
    });
  });
});

describe("decideItemKeyAction — dailyTask region", () => {
  it("navigates and acts on the cursored daily task", () => {
    const s = snap({
      region: "daily-task",
      dailyTaskIds: ["m1", "m2"],
      dailyTaskCursorId: "m1",
    });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "setDailyTaskCursor",
      id: "m2",
    });
    expect(decideItemKeyAction(s, press("o")).action).toEqual({
      type: "openDailyTask",
      id: "m1",
    });
    expect(decideItemKeyAction(s, press("x")).action).toEqual({
      type: "toggleDailyTaskDone",
      id: "m1",
    });
    expect(decideItemKeyAction(s, press("*")).action).toEqual({
      type: "toggleDailyTaskStar",
      id: "m1",
    });
    expect(decideItemKeyAction(s, press("Delete")).action).toEqual({
      type: "deleteDailyTask",
      id: "m1",
    });
  });
});

describe("decideItemKeyAction — comments region", () => {
  const cs: CommentEntry[] = [comment("c1", [reply("cr1")]), comment("c2")];

  it("moves / crosses across the flattened comment order", () => {
    const s = snap({ region: "comments", comments: cs, commentCursorId: "c1" });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "setCommentCursor",
      id: "cr1",
    });
    const bottom = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "c2",
    });
    expect(decideItemKeyAction(bottom, press("ArrowDown")).action).toEqual({
      type: "crossPane",
      dir: 1,
    });
  });

  it("edits / deletes a comment and a reply", () => {
    const onComment = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "c1",
    });
    expect(decideItemKeyAction(onComment, press("e")).action).toEqual({
      type: "editComment",
      id: "c1",
    });
    expect(decideItemKeyAction(onComment, press("Delete")).action).toEqual({
      type: "removeComment",
      id: "c1",
    });
    const onReply = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "cr1",
    });
    expect(decideItemKeyAction(onReply, press("Delete")).action).toEqual({
      type: "removeCommentReply",
      parentId: "c1",
      id: "cr1",
    });
  });

  it("no-ops edit/reply on a system milestone but deletes it", () => {
    const withSystem = [
      comment("c1", [reply("cr1")]),
      { kind: "system" as const, id: "s1", createdAt: "", message: "done" },
    ];
    const s = snap({
      region: "comments",
      comments: withSystem,
      commentCursorId: "s1",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("r")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("Delete")).action).toEqual({
      type: "removeSystemComment",
      id: "s1",
    });
  });

  it("opens the reply composer — on a reply, targets the owning comment", () => {
    const onComment = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "c1",
    });
    expect(decideItemKeyAction(onComment, press("r")).action).toEqual({
      type: "openCommentReply",
      id: "c1",
    });
    const onReply = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "cr1",
    });
    expect(decideItemKeyAction(onReply, press("r")).action).toEqual({
      type: "openCommentReply",
      id: "c1",
    });
  });

  it("consumes edit/reply/delete but no-ops on a read-only route", () => {
    const s = snap({
      region: "comments",
      comments: cs,
      commentCursorId: "c1",
      commentsReadOnly: true,
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("r")).action).toEqual({
      type: "consume",
    });
    expect(decideItemKeyAction(s, press("o")).action).toEqual({ type: "none" });
  });
});

describe("decideItemKeyAction — board list view", () => {
  const order = ["a", "b", "c"];

  it("moves down, clamps up, crosses down at the last row", () => {
    expect(
      decideItemKeyAction(
        snap({ boardOrder: order, boardCursorId: "a" }),
        press("ArrowDown"),
      ).action,
    ).toEqual({ type: "setBoardCursor", id: "b" });
    // ↑ at the first row clamps (board is the top of the vertical stack).
    expect(
      decideItemKeyAction(
        snap({ boardOrder: order, boardCursorId: "a" }),
        press("ArrowUp"),
      ).action,
    ).toEqual({ type: "setBoardCursor", id: "a" });
    expect(
      decideItemKeyAction(
        snap({ boardOrder: order, boardCursorId: "c" }),
        press("ArrowDown"),
      ).action,
    ).toEqual({ type: "crossPane", dir: 1 });
  });

  it("maps the Phase A/B single keys", () => {
    const s = snap({ boardOrder: order, boardCursorId: "b" });
    expect(decideItemKeyAction(s, press("ArrowRight")).action).toEqual({
      type: "toggleExpand",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("x")).action).toEqual({
      type: "toggleDone",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("s")).action).toEqual({
      type: "openMenu",
      kind: "status",
    });
    expect(decideItemKeyAction(s, press("v")).action).toEqual({
      type: "openMenu",
      kind: "horizon",
    });
    expect(decideItemKeyAction(s, press("*")).action).toEqual({
      type: "toggleStar",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("o")).action).toEqual({
      type: "openDetail",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "editItem",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("#")).action).toEqual({
      type: "deleteItem",
      id: "b",
    });
  });

  it("renames on bare Enter, opens detail on Shift+Enter", () => {
    const s = snap({ boardOrder: order, boardCursorId: "b" });
    expect(decideItemKeyAction(s, press("Enter")).action).toEqual({
      type: "editItem",
      id: "b",
    });
    expect(decideItemKeyAction(s, press("Enter", true)).action).toEqual({
      type: "openDetail",
      id: "b",
    });
  });
});

describe("decideItemKeyAction — board kanban view", () => {
  // 3 columns mapping to STATUS_ORDER[0..2] (inbox / ongoing / doing).
  const grid = [["a", "b"], ["c"], []];

  it("moves the cursor within the grid (non-shift)", () => {
    const s = snap({ view: "kanban", kanbanGrid: grid, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("ArrowDown")).action).toEqual({
      type: "moveKanbanCursor",
      id: "b",
      row: 1,
    });
  });

  it("Shift+→ changes status to the next column", () => {
    const s = snap({ view: "kanban", kanbanGrid: grid, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("ArrowRight", true)).action).toEqual({
      type: "changeStatus",
      id: "a",
      status: "ongoing",
    });
  });

  it("Shift+↓ reorders within the column", () => {
    const s = snap({ view: "kanban", kanbanGrid: grid, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("ArrowDown", true)).action).toEqual({
      type: "moveCard",
      id: "a",
      status: "inbox",
      before: null,
      after: "b",
    });
  });

  it("Shift+↑ at the top row consumes without moving", () => {
    const s = snap({ view: "kanban", kanbanGrid: grid, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("ArrowUp", true)).action).toEqual({
      type: "consume",
    });
  });

  it("opens detail on Enter/o/e and acts on the card", () => {
    const s = snap({ view: "kanban", kanbanGrid: grid, boardCursorId: "a" });
    expect(decideItemKeyAction(s, press("Enter")).action).toEqual({
      type: "openDetail",
      id: "a",
    });
    expect(decideItemKeyAction(s, press("e")).action).toEqual({
      type: "openDetail",
      id: "a",
    });
    expect(decideItemKeyAction(s, press("x")).action).toEqual({
      type: "toggleDone",
      id: "a",
    });
  });
});

// A board-route layout with every pane on screen: the board visible, no overlay
// route, sub pane + dailyTasks expanded, nothing modal. Tests override only the
// flags they exercise.
function flags(over: Partial<VisibilityFlags> = {}): VisibilityFlags {
  return {
    overlayRoute: false,
    railMode: "todo",
    boardCollapsed: false,
    archived: false,
    cold: false,
    view: "list",
    subPaneCollapsed: false,
    dailyTasksVisible: true,
    settingsOpen: false,
    commentSurface: false,
    timelineSurface: false,
    commentsCollapsed: false,
    commentsReadOnly: false,
    ...over,
  };
}

describe("regionVisible — board", () => {
  it("is visible on a list/kanban Todo board, hidden otherwise", () => {
    expect(regionVisible(flags(), "board")).toBe(true);
    expect(regionVisible(flags({ view: "kanban" }), "board")).toBe(true);
    expect(regionVisible(flags({ view: "horizon" }), "board")).toBe(false);
    expect(regionVisible(flags({ railMode: "notes" }), "board")).toBe(false);
    expect(regionVisible(flags({ overlayRoute: true }), "board")).toBe(false);
    expect(regionVisible(flags({ boardCollapsed: true }), "board")).toBe(false);
    expect(regionVisible(flags({ archived: true }), "board")).toBe(false);
    // Cold is a restore-only view like Archived — no roving board cursor.
    expect(regionVisible(flags({ cold: true }), "board")).toBe(false);
  });
});

describe("regionVisible — timeline", () => {
  it("hides on an overlay route without a timeline surface, or when collapsed", () => {
    // A comment-less overlay (Tag / Settings) → no center Activity pane.
    expect(regionVisible(flags({ overlayRoute: true }), "timeline")).toBe(
      false,
    );
    expect(regionVisible(flags({ subPaneCollapsed: true }), "timeline")).toBe(
      false,
    );
  });
  it("shows on a detail overlay route (its center Activity pane) unless collapsed", () => {
    expect(
      regionVisible(
        flags({ overlayRoute: true, timelineSurface: true }),
        "timeline",
      ),
    ).toBe(true);
    expect(
      regionVisible(
        flags({
          overlayRoute: true,
          timelineSurface: true,
          subPaneCollapsed: true,
        }),
        "timeline",
      ),
    ).toBe(false);
  });
  it("is always visible in Notes mode (sub pane expanded)", () => {
    expect(regionVisible(flags({ railMode: "notes" }), "timeline")).toBe(true);
  });
  it("hides on a maximized Todo board, shows otherwise", () => {
    // List view, board not collapsed → not maximized → timeline shows.
    expect(regionVisible(flags(), "timeline")).toBe(true);
    // Kanban (view !== list) with the board expanded → maximized → hidden.
    expect(regionVisible(flags({ view: "kanban" }), "timeline")).toBe(false);
    // Archived list with the board expanded → maximized → hidden.
    expect(regionVisible(flags({ archived: true }), "timeline")).toBe(false);
    // Cold maximizes the board (full-screen restore-only view), hiding timeline.
    expect(regionVisible(flags({ cold: true }), "timeline")).toBe(false);
    // …but collapsing the board un-maximizes it → timeline shows again.
    expect(
      regionVisible(
        flags({ view: "kanban", boardCollapsed: true }),
        "timeline",
      ),
    ).toBe(true);
  });
  it("hides in Wiki/Tags modes (neither todo nor notes)", () => {
    expect(regionVisible(flags({ railMode: "wiki" }), "timeline")).toBe(false);
    expect(regionVisible(flags({ railMode: null }), "timeline")).toBe(false);
  });
});

describe("regionVisible — composer", () => {
  it("hides when the sub pane is collapsed", () => {
    expect(regionVisible(flags({ subPaneCollapsed: true }), "composer")).toBe(
      false,
    );
  });
  it("shows in Todo/Notes off an overlay route", () => {
    expect(regionVisible(flags(), "composer")).toBe(true);
    expect(regionVisible(flags({ railMode: "notes" }), "composer")).toBe(true);
    expect(regionVisible(flags({ railMode: "wiki" }), "composer")).toBe(false);
  });
  it("on an overlay route follows the timeline surface (the center capture composer)", () => {
    expect(
      regionVisible(
        flags({ overlayRoute: true, timelineSurface: true }),
        "composer",
      ),
    ).toBe(true);
    expect(
      regionVisible(
        flags({ overlayRoute: true, timelineSurface: false }),
        "composer",
      ),
    ).toBe(false);
    // It's the center composer now, so it does NOT depend on the Daily tasks
    // column (that only gates the right-column Comments region).
    expect(
      regionVisible(
        flags({
          overlayRoute: true,
          timelineSurface: true,
          dailyTasksVisible: false,
        }),
        "composer",
      ),
    ).toBe(true);
  });
});

describe("regionVisible — comments / main / dailyTask", () => {
  it("comments needs a comment surface with the pane expanded", () => {
    expect(regionVisible(flags({ commentSurface: true }), "comments")).toBe(
      true,
    );
    expect(regionVisible(flags({ commentSurface: false }), "comments")).toBe(
      false,
    );
    // Its own collapse flag now (independent of the center Sub pane).
    expect(
      regionVisible(
        flags({ commentSurface: true, commentsCollapsed: true }),
        "comments",
      ),
    ).toBe(false);
    // The center Sub pane collapsing does NOT hide the right-column Comments.
    expect(
      regionVisible(
        flags({ commentSurface: true, subPaneCollapsed: true }),
        "comments",
      ),
    ).toBe(true);
    // Comments lives in the right column, so hiding Daily tasks hides it too.
    expect(
      regionVisible(
        flags({ commentSurface: true, dailyTasksVisible: false }),
        "comments",
      ),
    ).toBe(false);
  });
  it("comment-composer tracks comments but drops out on read-only surfaces", () => {
    expect(
      regionVisible(flags({ commentSurface: true }), "comment-composer"),
    ).toBe(true);
    // Archived (read-only) item omits the composer → no Tab stop.
    expect(
      regionVisible(
        flags({ commentSurface: true, commentsReadOnly: true }),
        "comment-composer",
      ),
    ).toBe(false);
    // Same column/collapse gates as the Comments list.
    expect(
      regionVisible(
        flags({ commentSurface: true, dailyTasksVisible: false }),
        "comment-composer",
      ),
    ).toBe(false);
    expect(
      regionVisible(
        flags({ commentSurface: true, commentsCollapsed: true }),
        "comment-composer",
      ),
    ).toBe(false);
  });
  it("main is the overlay-route Main pane unless Settings covers it", () => {
    expect(regionVisible(flags({ overlayRoute: true }), "main")).toBe(true);
    expect(regionVisible(flags(), "main")).toBe(false);
    expect(
      regionVisible(flags({ overlayRoute: true, settingsOpen: true }), "main"),
    ).toBe(false);
  });
  it("dailyTask follows the daily tasks toggle unless Settings is open", () => {
    expect(
      regionVisible(flags({ dailyTasksVisible: true }), "daily-task"),
    ).toBe(true);
    expect(
      regionVisible(flags({ dailyTasksVisible: false }), "daily-task"),
    ).toBe(false);
    expect(
      regionVisible(
        flags({ dailyTasksVisible: true, settingsOpen: true }),
        "daily-task",
      ),
    ).toBe(false);
  });
});

describe("cycleOrder", () => {
  it("uses the board/timeline order off an overlay route", () => {
    expect(cycleOrder(false)).toEqual([
      "board",
      "timeline",
      "composer",
      "daily-task",
    ]);
  });
  it("uses the main/timeline order on an overlay route, with comments + its composer in the right column", () => {
    expect(cycleOrder(true)).toEqual([
      "main",
      "timeline",
      "composer",
      "daily-task",
      "comments",
      "comment-composer",
    ]);
  });
});

describe("pickCyclePane", () => {
  const visible: Region[] = ["board", "timeline", "composer", "daily-task"];

  it("advances forward and wraps at the end", () => {
    expect(pickCyclePane(visible, "board", 1)).toBe("timeline");
    expect(pickCyclePane(visible, "daily-task", 1)).toBe("board");
  });
  it("steps backward and wraps at the start", () => {
    expect(pickCyclePane(visible, "timeline", -1)).toBe("board");
    expect(pickCyclePane(visible, "board", -1)).toBe("daily-task");
  });
  it("returns null when fewer than two panes are visible", () => {
    expect(pickCyclePane([], "board", 1)).toBeNull();
    expect(pickCyclePane(["board"], "board", 1)).toBeNull();
  });
  it("enters from the edge when current isn't in the visible set", () => {
    // "comments" is absent here (e.g. a route mismatch / just-blurred state). Tab
    // uses base = last (3) → wraps to the first pane; Shift+Tab uses base = 0 →
    // steps to the last pane. So a fresh Tab/Shift+Tab still lands on a real pane.
    expect(pickCyclePane(visible, "comments", 1)).toBe("board");
    expect(pickCyclePane(visible, "comments", -1)).toBe("daily-task");
  });
});

describe("crossColumn", () => {
  it("is the board center column for a center region off an overlay route", () => {
    expect(crossColumn(false, "timeline")).toEqual([
      "board",
      "timeline",
      "composer",
    ]);
  });
  it("is the main center column for a center region on an overlay route", () => {
    expect(crossColumn(true, "timeline")).toEqual([
      "main",
      "timeline",
      "composer",
    ]);
  });
  it("is the right column for a right-pane region (Daily tasks ↔ Comments ↔ its composer)", () => {
    const right = ["daily-task", "comments", "comment-composer"];
    expect(crossColumn(true, "comments")).toEqual(right);
    expect(crossColumn(true, "comment-composer")).toEqual(right);
    // The column is keyed off the region, so it holds off an overlay route too
    // (the daily-task handler only crosses when Comments is actually present).
    expect(crossColumn(false, "daily-task")).toEqual(right);
  });
});

describe("pickCrossPane", () => {
  const visible: Region[] = ["board", "timeline", "composer"];

  it("steps down / up without wrapping", () => {
    expect(pickCrossPane(visible, "board", 1)).toBe("timeline");
    expect(pickCrossPane(visible, "composer", -1)).toBe("timeline");
  });
  it("clamps (null) at the top and bottom of the column", () => {
    expect(pickCrossPane(visible, "board", -1)).toBeNull();
    expect(pickCrossPane(visible, "composer", 1)).toBeNull();
  });
  it("returns null when the current pane isn't in the column", () => {
    expect(pickCrossPane(visible, "daily-task", 1)).toBeNull();
  });
  it("skips a collapsed pane via the filtered visible set", () => {
    // Timeline collapsed out → board and composer are now adjacent.
    expect(pickCrossPane(["board", "composer"], "board", 1)).toBe("composer");
  });
});

describe("decideBack", () => {
  function back(over: Partial<BackSnapshot> = {}): BackSnapshot {
    return {
      showHelp: false,
      hasOverlayRoute: false,
      paneFocusHidden: false,
      ...over,
    };
  }

  it("closes help first, ahead of everything else", () => {
    expect(decideBack(back({ showHelp: true, hasOverlayRoute: true }))).toEqual(
      { type: "closeHelp" },
    );
  });
  it("returns to the board from an overlay route", () => {
    expect(decideBack(back({ hasOverlayRoute: true }))).toEqual({
      type: "backToBoard",
    });
  });
  it("blurs the focused pane when nothing is open", () => {
    expect(decideBack(back())).toEqual({ type: "blurPane" });
  });
  it("passes through once already blurred", () => {
    expect(decideBack(back({ paneFocusHidden: true }))).toEqual({
      type: "passthrough",
    });
  });
});
