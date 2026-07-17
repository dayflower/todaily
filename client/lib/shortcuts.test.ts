import { describe, expect, test } from "vitest";
import {
  type Combo,
  formatCombo,
  hintBarShortcuts,
  hintRegionFor,
  matchesCombo,
  SHORTCUTS,
  shortcutCombos,
  titleBarLabelFor,
} from "./shortcuts";

// A minimal KeyboardEvent-shaped object for the matcher.
function ev(
  key: string,
  mods: { meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean } = {},
) {
  return {
    key,
    metaKey: mods.meta ?? false,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
  };
}

describe("matchesCombo", () => {
  const combo: Combo = { key: "t", mod: true, shift: true }; // ⌘⇧T / Ctrl+Shift+T

  test("matches ⌘ on macOS, not Ctrl", () => {
    expect(
      matchesCombo(ev("t", { meta: true, shift: true }), combo, true),
    ).toBe(true);
    expect(
      matchesCombo(ev("t", { ctrl: true, shift: true }), combo, true),
    ).toBe(false);
  });

  test("matches Ctrl off macOS, not Meta", () => {
    expect(
      matchesCombo(ev("t", { ctrl: true, shift: true }), combo, false),
    ).toBe(true);
    expect(
      matchesCombo(ev("t", { meta: true, shift: true }), combo, false),
    ).toBe(false);
  });

  test("the opposite modifier must not be held alongside the mod", () => {
    // ⌘T with Ctrl also down should not match a plain ⌘T binding on macOS.
    const plain: Combo = { key: "t", mod: true };
    expect(matchesCombo(ev("t", { meta: true, ctrl: true }), plain, true)).toBe(
      false,
    );
  });

  test("requires the exact shift state", () => {
    expect(matchesCombo(ev("t", { meta: true }), combo, true)).toBe(false);
  });

  test("is case-insensitive on the key", () => {
    expect(
      matchesCombo(ev("T", { meta: true, shift: true }), combo, true),
    ).toBe(true);
  });

  test("⌘N and ⌘⇧N are distinct (shift disambiguates)", () => {
    const item: Combo = { key: "n", mod: true };
    const wiki: Combo = { key: "n", mod: true, shift: true };
    expect(matchesCombo(ev("n", { meta: true }), item, true)).toBe(true);
    expect(matchesCombo(ev("n", { meta: true }), wiki, true)).toBe(false);
    expect(matchesCombo(ev("n", { meta: true, shift: true }), wiki, true)).toBe(
      true,
    );
    expect(matchesCombo(ev("n", { meta: true, shift: true }), item, true)).toBe(
      false,
    );
  });

  test("ignoreShift accepts ? regardless of the shift flag", () => {
    const help: Combo = { key: "?", mod: true, ignoreShift: true };
    expect(matchesCombo(ev("?", { meta: true, shift: true }), help, true)).toBe(
      true,
    );
    expect(matchesCombo(ev("?", { meta: true }), help, true)).toBe(true);
  });

  test("symbol and digit keys match verbatim", () => {
    expect(
      matchesCombo(ev("[", { meta: true }), { key: "[", mod: true }, true),
    ).toBe(true);
    expect(
      matchesCombo(ev("0", { meta: true }), { key: "0", mod: true }, true),
    ).toBe(true);
    expect(
      matchesCombo(ev(",", { meta: true }), { key: ",", mod: true }, true),
    ).toBe(true);
  });

  test("matches via the layout char when key is layout-/IME-mangled", () => {
    // ⌘[ under an IME / JIS layout may report key as "Process"; the layout map
    // still resolves the physical key to "[".
    const horizon: Combo = { key: "[", mod: true };
    expect(
      matchesCombo(ev("Process", { meta: true }), horizon, true, "["),
    ).toBe(true);
    // A layout char that isn't the combo's key must not match.
    expect(
      matchesCombo(ev("Process", { meta: true }), horizon, true, "]"),
    ).toBe(false);
    // No layout char available → falls back to e.key (here "Process"), no match.
    expect(matchesCombo(ev("Process", { meta: true }), horizon, true)).toBe(
      false,
    );
  });

  test("named keys (Enter) match", () => {
    expect(
      matchesCombo(
        ev("Enter", { meta: true }),
        { key: "Enter", mod: true },
        true,
      ),
    ).toBe(true);
  });

  test("literal ctrl combo means Control on macOS, not Cmd", () => {
    const c: Combo = { key: "[", ctrl: true };
    // ⌃[ matches…
    expect(matchesCombo(ev("[", { ctrl: true }), c, true)).toBe(true);
    // …but ⌘[ does not (it stays the OS/browser history shortcut).
    expect(matchesCombo(ev("[", { meta: true }), c, true)).toBe(false);
    // Holding both Control and Cmd is not a bare ⌃[.
    expect(matchesCombo(ev("[", { ctrl: true, meta: true }), c, true)).toBe(
      false,
    );
  });

  test("literal ctrl combo matches Control on Windows/Linux too", () => {
    const c: Combo = { key: "]", ctrl: true };
    expect(matchesCombo(ev("]", { ctrl: true }), c, false)).toBe(true);
    expect(matchesCombo(ev("]", { meta: true }), c, false)).toBe(false);
  });
});

describe("formatCombo", () => {
  test("macOS uses symbols with no separators", () => {
    expect(formatCombo({ key: "t", mod: true, shift: true }, true)).toBe("⌘⇧T");
    expect(formatCombo({ key: "Enter", mod: true }, true)).toBe("⌘↩");
    expect(formatCombo({ key: "[", mod: true }, true)).toBe("⌘[");
    expect(formatCombo({ key: ",", mod: true }, true)).toBe("⌘,");
  });

  test("non-macOS spells out Ctrl/Shift with +", () => {
    expect(formatCombo({ key: "t", mod: true, shift: true }, false)).toBe(
      "Ctrl+Shift+T",
    );
    expect(formatCombo({ key: "Enter", mod: true }, false)).toBe("Ctrl+Enter");
  });

  test("literal ctrl renders as ⌃ on macOS, Ctrl elsewhere", () => {
    expect(formatCombo({ key: "[", ctrl: true }, true)).toBe("⌃[");
    expect(formatCombo({ key: "]", ctrl: true }, false)).toBe("Ctrl+]");
  });
});

describe("SHORTCUTS registry", () => {
  test("action ids are unique", () => {
    const ids = SHORTCUTS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("no two bound combos collide", () => {
    const seen = new Map<string, string>();
    for (const def of SHORTCUTS) {
      if (def.manual) continue;
      const c = def.combo;
      const sig = [
        c.key,
        c.mod ? "m" : "",
        c.ctrl ? "c" : "",
        c.shift ? "s" : "",
        c.alt ? "a" : "",
      ].join("|");
      expect(seen.has(sig)).toBe(false);
      seen.set(sig, def.id);
    }
  });

  test("every Layer-2 binding is display-only (manual)", () => {
    // Layer-2 single keys carry no modifier, so the registry loop must never
    // bind them (typing `x` in an editor would otherwise fire them) — App's
    // cursor dispatcher owns the real bindings.
    for (const def of SHORTCUTS) {
      if (def.layer === 2) expect(def.manual).toBe(true);
    }
  });
});

describe("shortcutCombos", () => {
  test("returns the alternates when present, else the single combo", () => {
    expect(
      shortcutCombos({ id: "x", label: "", group: "", combo: { key: "x" } }),
    ).toEqual([{ key: "x" }]);
    expect(
      shortcutCombos({
        id: "x",
        label: "",
        group: "",
        combo: { key: "Enter" },
        combos: [{ key: "Enter" }, { key: "e" }],
      }),
    ).toEqual([{ key: "Enter" }, { key: "e" }]);
  });
});

describe("hintBarShortcuts", () => {
  test("includes shared `board` keys on both board views", () => {
    const list = hintBarShortcuts("board-list").map((d) => d.id);
    const kanban = hintBarShortcuts("board-kanban").map((d) => d.id);
    // `x` (done, region `board`) shows on both.
    expect(list).toContain("cursor.done");
    expect(kanban).toContain("cursor.done");
  });

  test("view-specific keys only show on their own board view", () => {
    const list = hintBarShortcuts("board-list").map((d) => d.id);
    const kanban = hintBarShortcuts("board-kanban").map((d) => d.id);
    // `s` (status menu) is List-only; `Shift+←/→` (move card) is Kanban-only.
    expect(list).toContain("cursor.status");
    expect(kanban).not.toContain("cursor.status");
    expect(kanban).toContain("kanban.moveCard");
    expect(list).not.toContain("kanban.moveCard");
  });

  test("global single keys (Tab / ?) show in every region, even none", () => {
    for (const region of [
      "board-list",
      "board-kanban",
      "timeline",
      "daily-task",
      null,
    ] as const) {
      const ids = hintBarShortcuts(region).map((d) => d.id);
      expect(ids).toContain("pane.cycle");
      expect(ids).toContain("help.key");
    }
  });

  test("a null region (full-page / composer) leaves only the globals", () => {
    expect(hintBarShortcuts(null).every((d) => d.region === undefined)).toBe(
      true,
    );
  });

  test("only `hint`-flagged Layer-2 entries appear", () => {
    for (const def of hintBarShortcuts("timeline")) {
      expect(def.layer).toBe(2);
      expect(def.hint).toBe(true);
    }
  });
});

describe("titleBarLabelFor", () => {
  // Everything off / at the todo-mode baseline; tests override per case.
  const base = {
    settingsOpen: false,
    detailItem: false,
    wikiName: null,
    dailyTaskId: null,
    tagName: null,
    mode: "todo",
  } as const;

  test("route precedence: settings > detail > wiki > dailyTask > tag > mode", () => {
    expect(titleBarLabelFor({ ...base, settingsOpen: true })).toBe("Settings");
    expect(titleBarLabelFor({ ...base, detailItem: true })).toBe("Todo");
    expect(titleBarLabelFor({ ...base, wikiName: "Page" })).toBe("Wiki");
    expect(titleBarLabelFor({ ...base, dailyTaskId: "m1" })).toBe(
      "Daily task notes",
    );
    expect(titleBarLabelFor({ ...base, tagName: "foo" })).toBe("Tag");
    // Settings always wins over the other routes.
    expect(
      titleBarLabelFor({ ...base, settingsOpen: true, wikiName: "Page" }),
    ).toBe("Settings");
  });

  test("falls back to the main mode's label", () => {
    expect(titleBarLabelFor(base)).toBe("Todo");
    expect(titleBarLabelFor({ ...base, mode: "notes" })).toBe("Daily notes");
    expect(titleBarLabelFor({ ...base, mode: "tags" })).toBe("Tags");
    expect(titleBarLabelFor({ ...base, mode: "wiki" })).toBe("Wiki");
  });
});

describe("hintRegionFor", () => {
  // The board-focused Todo view baseline; tests override per case.
  const base = {
    region: "board",
    settingsOpen: false,
    detailId: null,
    dailyTaskId: null,
    wikiName: null,
    tagName: null,
    view: "list",
    archived: false,
    boardCollapsed: false,
    subPaneCollapsed: false,
    dailyTasksVisible: true,
  } as const;

  test("board region maps to the view-specific hint set", () => {
    expect(hintRegionFor(base)).toBe("board-list");
    expect(hintRegionFor({ ...base, view: "kanban" })).toBe("board-kanban");
    // The all-horizons board is not cursor-navigable → globals only.
    expect(hintRegionFor({ ...base, view: "horizon" })).toBe(null);
  });

  test("a collapsed / archived board shows no board hints", () => {
    expect(hintRegionFor({ ...base, boardCollapsed: true })).toBe(null);
    expect(hintRegionFor({ ...base, archived: true })).toBe(null);
  });

  test("settings suppresses every hint region", () => {
    expect(hintRegionFor({ ...base, settingsOpen: true })).toBe(null);
    expect(
      hintRegionFor({ ...base, settingsOpen: true, region: "daily-task" }),
    ).toBe(null);
  });

  test("daily-task region needs its pane visible", () => {
    expect(hintRegionFor({ ...base, region: "daily-task" })).toBe("daily-task");
    expect(
      hintRegionFor({
        ...base,
        region: "daily-task",
        dailyTasksVisible: false,
      }),
    ).toBe(null);
  });

  test("comments hints only on a comment surface with the pane expanded", () => {
    expect(hintRegionFor({ ...base, region: "comments", detailId: "i1" })).toBe(
      "comments",
    );
    expect(
      hintRegionFor({ ...base, region: "comments", wikiName: "Page" }),
    ).toBe("comments");
    expect(
      hintRegionFor({
        ...base,
        region: "comments",
        detailId: "i1",
        subPaneCollapsed: true,
      }),
    ).toBe(null);
    // No overlay route up → the comments region has no surface.
    expect(hintRegionFor({ ...base, region: "comments" })).toBe(null);
  });

  test("an overlay route suppresses the board / timeline hints", () => {
    expect(hintRegionFor({ ...base, detailId: "i1" })).toBe(null);
    expect(hintRegionFor({ ...base, tagName: "foo" })).toBe(null);
    expect(
      hintRegionFor({ ...base, region: "timeline", wikiName: "Page" }),
    ).toBe(null);
  });

  test("timeline region needs the Sub pane expanded", () => {
    expect(hintRegionFor({ ...base, region: "timeline" })).toBe("timeline");
    expect(
      hintRegionFor({ ...base, region: "timeline", subPaneCollapsed: true }),
    ).toBe(null);
  });

  test("cursor-less regions (composer / main) show globals only", () => {
    expect(hintRegionFor({ ...base, region: "composer" })).toBe(null);
    expect(hintRegionFor({ ...base, region: "main" })).toBe(null);
  });
});
