import { describe, expect, it } from "vitest";
import type { AppSettings, ComposerKey } from "../store/types";
import {
  comboOf,
  composerKeyLabel,
  resolveComposerKeys,
  resolveReplyKeys,
} from "./composerKeys";

// A KeyboardEvent stand-in carrying only the modifier flags `comboOf` reads.
const evt = (mods: Partial<KeyboardEvent>) => mods as KeyboardEvent;

describe("comboOf", () => {
  it("maps a bare Enter to `enter`", () => {
    expect(comboOf(evt({}))).toBe("enter");
    expect(comboOf(null)).toBe("enter");
  });

  it("maps each modifier to its key", () => {
    expect(comboOf(evt({ shiftKey: true }))).toBe("shift");
    expect(comboOf(evt({ metaKey: true }))).toBe("cmd");
    expect(comboOf(evt({ altKey: true }))).toBe("option");
    expect(comboOf(evt({ ctrlKey: true }))).toBe("ctrl");
  });

  it("resolves to one key by precedence when several modifiers are held", () => {
    expect(comboOf(evt({ metaKey: true, shiftKey: true }))).toBe("cmd");
    expect(comboOf(evt({ ctrlKey: true, altKey: true }))).toBe("ctrl");
  });
});

describe("composerKeyLabel", () => {
  // The Return arrow carries a trailing U+FE0E text-presentation selector.
  const RET = "↩︎";
  it("uses modifier glyphs + a monochrome Return arrow on macOS", () => {
    expect(composerKeyLabel("enter", true)).toBe(RET);
    expect(composerKeyLabel("shift", true)).toBe(`⇧${RET}`);
    expect(composerKeyLabel("cmd", true)).toBe(`⌘${RET}`);
    expect(composerKeyLabel("option", true)).toBe(`⌥${RET}`);
    expect(composerKeyLabel("ctrl", true)).toBe(`⌃${RET}`);
  });

  it("spells the keys out elsewhere (cmd → Win)", () => {
    expect(composerKeyLabel("enter", false)).toBe("Enter");
    expect(composerKeyLabel("shift", false)).toBe("Shift+Enter");
    expect(composerKeyLabel("cmd", false)).toBe("Win+Enter");
    expect(composerKeyLabel("option", false)).toBe("Alt+Enter");
    expect(composerKeyLabel("ctrl", false)).toBe("Ctrl+Enter");
  });
});

describe("resolveComposerKeys", () => {
  it("defaults to Enter-sends with no settings", () => {
    expect(resolveComposerKeys(null)).toEqual({
      send: ["enter"],
      newline: ["shift"],
    });
  });

  it("derives from the legacy enterToSend boolean", () => {
    expect(resolveComposerKeys({ enterToSend: false } as AppSettings)).toEqual({
      send: ["shift"],
      newline: ["enter"],
    });
  });

  it("prefers the explicit key sets, ordered canonically", () => {
    const s = {
      enterToSend: true,
      sendKeys: ["cmd", "enter"],
      newlineKeys: ["option", "shift"],
    } as AppSettings;
    expect(resolveComposerKeys(s)).toEqual({
      send: ["enter", "cmd"],
      newline: ["shift", "option"],
    });
  });

  it("falls back to a non-empty send set but honors an empty newline set", () => {
    const s: AppSettings = { vaultRoot: null, sendKeys: [], newlineKeys: [] };
    expect(resolveComposerKeys(s)).toEqual({ send: ["enter"], newline: [] });
  });
});

describe("resolveReplyKeys", () => {
  const composer: { send: ComposerKey[]; newline: ComposerKey[] } = {
    send: ["cmd"],
    newline: ["shift"],
  };

  it("matches the composer when the reply keys are unset", () => {
    expect(resolveReplyKeys(null, composer)).toEqual({
      matchesComposer: true,
      pair: composer,
    });
  });

  it("uses an explicit reply pair when set", () => {
    const s = {
      replySendKeys: ["shift", "enter"],
      replyNewlineKeys: ["option"],
    } as AppSettings;
    expect(resolveReplyKeys(s, composer)).toEqual({
      matchesComposer: false,
      pair: { send: ["enter", "shift"], newline: ["option"] },
    });
  });
});
