import { describe, expect, test } from "vitest";
import { type Combo, formatCombo, matchesCombo, SHORTCUTS } from "./shortcuts";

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
});
